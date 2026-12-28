import pytest
from fastapi.testclient import TestClient

import api.main as api_main
from storage import SakshiEngine


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("SAKSHI_ADMIN_PASSCODE", "test-admin-pass")
    engine = SakshiEngine(db_path=tmp_path / "s.db")
    monkeypatch.setattr(api_main, "engine", engine)
    with TestClient(api_main.app) as c:
        yield c
    engine.db.close()


def login(c, officer, passcode):
    r = c.post("/api/auth/login", json={"officer_id": officer, "passcode": passcode})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["token"]}


@pytest.mark.parametrize("path,body", [
    ("/api/redteam/attack", {"attack_type": "delete_record"}),
    ("/api/redteam/attack", {"attack_type": "modify_content"}),
    ("/api/redteam/attack", {"attack_type": "backdate_entry"}),
    ("/api/redteam/attack", {"attack_type": "reorder_records"}),
    ("/api/redteam/attack", {"attack_type": "post_revocation_forgery"}),
    ("/api/redteam/restore", None),
])
def test_destructive_routes_need_admin(client, path, body):
    assert client.post(path, json=body).status_code == 401
    officer = login(client, "MH-REV-01", "sakshi-rev-2027")
    assert client.post(path, json=body, headers=officer).status_code == 403


def test_public_compute_routes_enforce_safe_caps(client):
    # split_view_fork is read-only and allowed anonymously
    fork = client.post("/api/redteam/attack", json={"attack_type": "split_view_fork"})
    assert fork.status_code == 200
    assert fork.json()["sakshi_verdict"]["detected"] is True

    # Fuzz rejects excessive trials / honest_trials
    assert client.post("/api/redteam/fuzz", json={"trials": 101}).status_code == 422
    assert client.post("/api/redteam/fuzz", json={"honest_trials": 51}).status_code == 422
    ok_fuzz = client.post("/api/redteam/fuzz", json={"trials": 16, "honest_trials": 10})
    assert ok_fuzz.status_code == 200
    assert ok_fuzz.json()["attack_trials"] == 16

    # Benchmark rejects excessive records / probes
    assert client.post("/api/benchmark/run", json={"records": 100_001}).status_code == 422
    assert client.post("/api/benchmark/run", json={"probes": 501}).status_code == 422
    ok_bench = client.post("/api/benchmark/run", json={"records": 500, "probes": 10})
    assert ok_bench.status_code == 200
    assert ok_bench.json()["records"] == 500


def test_admin_not_advertised_and_disabled_without_env(client, monkeypatch):
    ids = [o["officer_id"] for o in client.get("/api/auth/demo-officers").json()["officers"]]
    assert "MH-ADMIN-01" not in ids
    monkeypatch.delenv("SAKSHI_ADMIN_PASSCODE")
    for guess in ("sakshi-admin-2027", "__invalid__"):
        r = client.post("/api/auth/login", json={"officer_id": "MH-ADMIN-01", "passcode": guess})
        assert r.status_code == 401


def test_client_cannot_backdate(client):
    h = login(client, "MH-REV-01", "sakshi-rev-2027")
    r = client.post("/api/records/issue", headers=h, json={
        "dept": "REV-LAND", "record_id": "BACK/1", "fields": {"a": "b"}, "issued_at": 1})
    assert r.status_code == 201
    proof = client.get("/api/record/proof", params={"record_id": "BACK/1"}).json()
    assert proof["entry"]["at"] > 1_700_000_000


def test_signing_keys_depend_on_secret_seed(tmp_path, monkeypatch):
    def keys(seed, name):
        monkeypatch.setenv("SAKSHI_KEY_SEED", seed)
        e = SakshiEngine(db_path=tmp_path / name)
        out = [k["public_key_hex"] for k in e.list_keys()]
        e.db.close()
        return out

    assert keys("one", "a.db") == keys("one", "b.db")
    assert keys("one", "c.db") != keys("two", "d.db")


def test_local_records_verify_after_restart_without_env_seed(tmp_path, monkeypatch):
    monkeypatch.delenv("SAKSHI_KEY_SEED", raising=False)
    keys = []
    for _ in range(2):
        engine = SakshiEngine(db_path=tmp_path / "r.db")
        keys.append([k["public_key_hex"] for k in engine.list_keys()])
        engine.db.close()
    assert keys[0] == keys[1]


def test_rotated_key_and_issued_record_survive_engine_restart(tmp_path, monkeypatch):
    monkeypatch.setenv("SAKSHI_KEY_SEED", "persist-rotation-test-seed")
    db_path = tmp_path / "rot.db"

    e1 = SakshiEngine(db_path=db_path)
    rot = e1.rotate_key("REV-LAND", "mh-rev-land-key-2", revoke_old=True, reason="Restart persistence test")
    new_pub_hex = rot["new_key"]["public_key_hex"]
    issued = e1.issue_record(
        dept="REV-LAND",
        record_id="7-12/ROT/2026/1",
        fields={"owner_name": "Persisted Key Holder (Synthetic)"},
    )
    assert issued["issuer_kid"] == "mh-rev-land-key-2"
    holder_token = issued["holder_token"]
    e1.db.close()

    # Re-open SakshiEngine from the same SQLite file
    e2 = SakshiEngine(db_path=db_path)
    try:
        keys = {k["key_id"]: k for k in e2.list_keys("REV-LAND")}
        assert "mh-rev-land-key-2" in keys
        assert keys["mh-rev-land-key-2"]["public_key_hex"] == new_pub_hex
        assert keys["mh-rev-land-key-2"]["is_active"] is True
        assert keys["mh-rev-land-key-1"]["revoked_at"] is not None

        ver = e2.verify_online("7-12/ROT/2026/1", dept="REV-LAND", holder_token=holder_token)
        assert ver["valid"] is True
        assert ver["checks"]["issuer_signature"] is True
        assert ver["checks"]["issuer_key_detail"] == "VALID"
        assert ver["pii_unlocked"] is True
        assert ver["fields"]["owner_name"] == "Persisted Key Holder (Synthetic)"
    finally:
        e2.db.close()


def test_holder_token_blocks_anonymous_pii_and_demo_endpoint_only_for_seeded(client):
    # Seeded record: anonymous proof locks PII but returns cryptographic proof & field_hashes
    anon = client.get("/api/record/proof", params={"record_id": "7-12/PUNE/2026/0042"})
    assert anon.status_code == 200
    a = anon.json()
    assert a["pii_unlocked"] is False
    assert a["fields"] is None
    assert "Aarav Deshmukh" not in anon.text
    assert len(a["merkle_proof"]) > 0
    assert a["smt"]["is_latest_version"] is True
    assert len(a["field_hashes"]) > 0
    assert a["issuer_authority"]["officer_name"] == "Rajesh Kulkarni"

    # Demo endpoint works ONLY for seeded records
    demo_ok = client.get("/api/records/7-12/PUNE/2026/0042/demo-holder-token")
    assert demo_ok.status_code == 200
    demo_tok = demo_ok.json()["holder_token"]

    unlocked = client.get("/api/record/proof", params={"record_id": "7-12/PUNE/2026/0042", "h": demo_tok})
    assert unlocked.status_code == 200
    assert unlocked.json()["pii_unlocked"] is True
    assert unlocked.json()["fields"]["owner_name"] == "Aarav Deshmukh (Synthetic)"

    # Newly issued record: NEVER exposes demo holder token (404), blocks anonymous & wrong token
    rev = login(client, "MH-REV-01", "sakshi-rev-2027")
    issued = client.post(
        "/api/records/issue",
        headers=rev,
        json={"dept": "REV-LAND", "record_id": "7-12/PRIV/2026/99", "fields": {"owner_name": "Secret Citizen"}},
    )
    assert issued.status_code == 201
    real_tok = issued.json()["holder_token"]
    assert client.get("/api/records/7-12/PRIV/2026/99/demo-holder-token").status_code == 404
    assert client.get("/api/record/proof", params={"record_id": "7-12/PRIV/2026/99", "h": "wrong-token"}).json()["fields"] is None
    assert client.get("/api/record/proof", params={"record_id": "7-12/PRIV/2026/99"}).json()["fields"] is None
    assert "Secret Citizen" not in client.get("/api/records").text
    # Authorized issuing officer CAN view their own dept's plaintext
    as_officer = client.get("/api/record/proof", params={"record_id": "7-12/PRIV/2026/99"}, headers=rev).json()
    assert as_officer["pii_unlocked"] is True
    assert as_officer["fields"]["owner_name"] == "Secret Citizen"
    # Citizen with real holder_token unlocks cleanly
    as_holder = client.get("/api/record/proof", params={"record_id": "7-12/PRIV/2026/99", "h": real_tok}).json()
    assert as_holder["pii_unlocked"] is True
    assert as_holder["fields"]["owner_name"] == "Secret Citizen"


def test_5mb_field_payload_rejected(client):
    rev = login(client, "MH-REV-01", "sakshi-rev-2027")
    resp = client.post(
        "/api/records/issue",
        headers=rev,
        json={
            "dept": "REV-LAND",
            "record_id": "7-12/BLOAT/1",
            "fields": {"blob": "A" * (5 * 1024 * 1024)},
        },
    )
    assert resp.status_code in (400, 422)

    # Record ID > 120 chars rejected
    long_id = client.post(
        "/api/records/issue",
        headers=rev,
        json={
            "dept": "REV-LAND",
            "record_id": "R" * 121,
            "fields": {"owner_name": "ok"},
        },
    )
    assert long_id.status_code in (400, 422)

    # > 30 keys rejected
    too_many_keys = client.post(
        "/api/records/issue",
        headers=rev,
        json={
            "dept": "REV-LAND",
            "record_id": "7-12/KEYS/1",
            "fields": {f"k{i}": "v" for i in range(31)},
        },
    )
    assert too_many_keys.status_code in (400, 422)


def test_duplicate_rotate_key_preserves_old_active_key():
    from core.keys import KeyRegistry

    reg = KeyRegistry()
    reg.generate_and_register("REV-LAND", "k1", created_at=100, seed="seed-k1")
    with pytest.raises(ValueError, match="already registered"):
        reg.rotate_key("REV-LAND", "k1", rotated_at=200, revoke_old=True, reason="dup test")

    old_rec = reg.get_key_record("REV-LAND", "k1")
    assert old_rec is not None
    assert old_rec.is_active is True
    assert old_rec.revoked_at is None
    kid, _ = reg.get_active_signing_key("REV-LAND")
    assert kid == "k1"
