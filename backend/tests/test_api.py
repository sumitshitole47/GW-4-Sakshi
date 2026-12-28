"""
End-to-end API verification tests for SAKSHI FastAPI backend.
Covers all 9 required checks plus QR PNG generation and public-only key exposure.
Uses an isolated temporary SQLite database per test module so backend/data/sakshi.db
stays clean.
"""
from __future__ import annotations

import copy
import sqlite3
from pathlib import Path
from typing import Iterator

import pytest
from fastapi.testclient import TestClient

import api.main as api_main
from core.merkle import verify_inclusion
from storage import SakshiEngine


SYNTHETIC_PII_NEEDLES = [
    "Aarav Deshmukh",
    "Meera Kulkarni",
    "Rohan Patil",
    "Priya Joshi",
    "Vikramaditya Pawar",
    "Ananya Gokhale",
    "Kabir Sawant",
    "Kavya Rao",
    "Siddharth Hegde",
    "Baner, Haveli, Pune",
    "Kothrud, Pune City",
    "Wagholi, Haveli, Pune",
    "DEMO-ID-MH-0042",
    "DEMO-ID-KA-1102",
    "142/2B",
    "Sahyadri Civic Infra LLP",
    "PMC Model Hospital",
    "2026-01-08",
]


@pytest.fixture()
def client_and_db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[tuple[TestClient, Path]]:
    monkeypatch.setenv("SAKSHI_ADMIN_PASSCODE", "sakshi-admin-2027")  # test-only value
    db_path = tmp_path / "sakshi_test.db"
    isolated_engine = SakshiEngine(db_path=db_path, auto_seed=True)
    monkeypatch.setattr(api_main, "engine", isolated_engine)
    with TestClient(api_main.app) as client:
        yield client, db_path
    isolated_engine.db.close()


def _login_headers(client: TestClient, officer_id: str, passcode: str) -> dict[str, str]:
    resp = client.post("/api/auth/login", json={"officer_id": officer_id, "passcode": passcode})
    assert resp.status_code == 200, resp.text
    token = resp.json()["token"]
    return {"Authorization": f"Bearer {token}"}


def test_1_seeded_records_have_zero_pii_in_public_log(client_and_db: tuple[TestClient, Path]) -> None:
    client, db_path = client_and_db

    health = client.get("/api/health")
    assert health.status_code == 200
    h = health.json()
    assert h["status"] == "ok"
    assert h["log_size"] == 10
    assert h["ka_log_size"] == 3
    assert h["monitor_status"] == "HEALTHY"
    assert h["federation_anchors"] == 1

    records_resp = client.get("/api/records")
    assert records_resp.status_code == 200
    assert records_resp.json()["count"] == 10  # 8 MH + 2 KA

    # Query SQLite directly to verify 0 bytes of synthetic PII in public_log_entries
    conn = sqlite3.connect(str(db_path))
    try:
        rows = conn.execute("SELECT origin, leaf_index, entry_json, dept, record_id FROM public_log_entries").fetchall()
        assert len(rows) == 13
        combined_public_text = "\n".join(str(r) for r in rows)
        for needle in SYNTHETIC_PII_NEEDLES:
            assert needle not in combined_public_text, f"PII leaked into public_log_entries: {needle}"
    finally:
        conn.close()


def test_2_issue_proof_and_online_verify_smt_latest(client_and_db: tuple[TestClient, Path]) -> None:
    client, _ = client_and_db
    headers = _login_headers(client, "MH-REV-01", "sakshi-rev-2027")

    issue = client.post(
        "/api/records/issue",
        headers=headers,
        json={
            "dept": "REV-LAND",
            "record_id": "7-12/TEST/2026/9001",
            "fields": {
                "owner_name": "Neha Patil (Synthetic)",
                "survey_number": "77/1A",
                "village": "Aundh, Pune",
                "phone": "9000012345",
            },
        },
    )
    assert issue.status_code == 201
    issued = issue.json()
    assert issued["version"] == 1
    assert issued["status"] == "ISSUED"
    assert issued["monitor"]["ok"] is True

    # Fetch proof anonymously: PII must be locked (fields=None, pii_unlocked=False)
    proof_anon = client.get("/api/records/7-12/TEST/2026/9001/proof")
    assert proof_anon.status_code == 200
    anon_json = proof_anon.json()
    assert anon_json["pii_unlocked"] is False
    assert anon_json["fields"] is None
    assert "Neha Patil" not in proof_anon.text

    # Fetch proof via both path-param and query-param alias using holder_token
    holder_token = issued["holder_token"]
    assert holder_token and len(holder_token) >= 16
    proof_path = client.get("/api/records/7-12/TEST/2026/9001/proof", params={"h": holder_token})
    proof_query = client.get(
        "/api/record/proof",
        params={"record_id": "7-12/TEST/2026/9001", "dept": "REV-LAND"},
        headers={"X-Holder-Token": holder_token},
    )
    assert proof_path.status_code == 200
    assert proof_query.status_code == 200

    proof = proof_path.json()
    assert proof["is_latest"] is True
    assert proof["smt"]["is_latest_version"] is True
    assert proof["smt"]["is_not_revoked"] is True
    assert proof["trace_inclusion_path"] is not None
    assert proof["pii_unlocked"] is True
    assert proof["fields"]["owner_name"] == "Neha Patil (Synthetic)"

    # Online verify passes
    online = client.post(
        "/api/verify/online",
        json={"record_id": "7-12/TEST/2026/9001", "dept": "REV-LAND"},
    )
    assert online.status_code == 200
    v = online.json()
    assert v["valid"] is True
    assert v["checks"]["checkpoint_signature"] is True
    assert v["checks"]["merkle_inclusion"] is True
    assert v["checks"]["issuer_signature"] is True
    assert v["checks"]["smt_is_latest_version"] is True
    assert v["checks"]["not_revoked"] is True


def test_3_correct_v2_and_revoke_v3_lifecycle(client_and_db: tuple[TestClient, Path]) -> None:
    client, _ = client_and_db
    headers = _login_headers(client, "MH-REV-01", "sakshi-rev-2027")

    rid = "7-12/LIFE/2026/3001"
    r1 = client.post(
        "/api/records/issue",
        headers=headers,
        json={"dept": "REV-LAND", "record_id": rid, "fields": {"owner_name": "Kiran More (Synthetic)", "area": "1.0"}},
    )
    assert r1.status_code == 201

    r2 = client.post(
        f"/api/records/{rid}/correct",
        headers=headers,
        json={"dept": "REV-LAND", "fields": {"owner_name": "Kiran More (Synthetic)", "area": "1.2"}},
    )
    assert r2.status_code == 200
    assert r2.json()["version"] == 2
    assert r2.json()["status"] == "CORRECTED"

    r3 = client.post(
        f"/api/records/{rid}/revoke",
        headers=headers,
        json={"dept": "REV-LAND", "reason": "Duplicate survey order"},
    )
    assert r3.status_code == 200
    assert r3.json()["version"] == 3
    assert r3.json()["status"] == "REVOKED"

    # Old v1 must fail SMT latest check
    p1 = client.get(f"/api/records/{rid}/proof", params={"version": 1}).json()
    assert p1["is_latest"] is False
    assert p1["smt"]["is_latest_version"] is False

    # v3 proves latest AND REVOKED
    p3 = client.get(f"/api/records/{rid}/proof", params={"version": 3}).json()
    assert p3["status"] == "REVOKED"
    assert p3["is_revoked"] is True
    assert p3["smt"]["is_latest_version"] is True
    assert p3["smt"]["is_not_revoked"] is False

    # Online verify of v3 returns valid=False because not_revoked is False
    ov = client.post("/api/verify/online", json={"record_id": rid, "version": 3}).json()
    assert ov["valid"] is False
    assert ov["checks"]["smt_is_latest_version"] is True
    assert ov["checks"]["not_revoked"] is False


def test_4_selective_disclosure_reveals_chosen_and_rejects_tamper(client_and_db: tuple[TestClient, Path]) -> None:
    client, _ = client_and_db

    rid = "7-12/PUNE/2026/0042"
    # Anonymous selective disclosure must be rejected
    unauth_disc = client.post(
        f"/api/records/{rid}/disclosure",
        json={"reveal_keys": ["survey_number", "village"]},
    )
    assert unauth_disc.status_code == 403

    # Fetch synthetic demo holder token for seeded record
    demo_tok_resp = client.get(f"/api/records/{rid}/demo-holder-token")
    assert demo_tok_resp.status_code == 200
    holder_token = demo_tok_resp.json()["holder_token"]

    disc_resp = client.post(
        f"/api/records/{rid}/disclosure",
        json={"reveal_keys": ["survey_number", "village"], "holder_token": holder_token},
    )
    assert disc_resp.status_code == 200
    disc = disc_resp.json()
    bundle = disc["bundle"]
    commit = disc["record_commit"]

    assert set(bundle["revealed"].keys()) == {"survey_number", "village"}
    assert "owner_name" not in bundle["revealed"]
    assert "citizen_ref" not in bundle["revealed"]
    assert disc["revealed_count"] == 2
    assert disc["hidden_count"] >= 4

    # Valid disclosure passes
    ok_resp = client.post(
        "/api/records/verify-disclosure",
        json={"bundle": bundle, "record_commit": commit},
    )
    assert ok_resp.status_code == 200
    assert ok_resp.json()["valid"] is True

    # Tampered field value is rejected
    tampered = copy.deepcopy(bundle)
    tampered["revealed"]["village"]["value"] = "Tampered Village"
    bad_resp = client.post(
        "/api/records/verify-disclosure",
        json={"bundle": tampered, "expected_record_commit": commit},
    )
    assert bad_resp.status_code == 200
    assert bad_resp.json()["valid"] is False


def test_5_crypto_shredding_erases_dek_but_merkle_proof_valid(client_and_db: tuple[TestClient, Path]) -> None:
    client, db_path = client_and_db
    headers = _login_headers(client, "MH-MUN-01", "sakshi-mun-2027")

    rid = "CERT/PMC/2026/4410"
    shred_resp = client.post(f"/api/records/{rid}/shred", headers=headers)
    assert shred_resp.status_code == 200
    s = shred_resp.json()
    assert s["is_shredded"] is True
    assert s["pii_readable"] is False
    assert s["merkle_proof_still_valid"] is True

    # Vault proof endpoint returns is_shredded=True and fields=None
    proof_resp = client.get(f"/api/records/{rid}/proof")
    assert proof_resp.status_code == 200
    proof = proof_resp.json()
    assert proof["is_shredded"] is True
    assert proof["fields"] is None

    # Public Merkle proof STILL verifies mathematically
    assert verify_inclusion(
        bytes.fromhex(proof["leaf_hash_hex"]),
        proof["leaf_index"],
        proof["checkpoint"]["size"],
        [bytes.fromhex(h) for h in proof["merkle_proof"]],
        bytes.fromhex(proof["checkpoint"]["root_hex"]),
    )

    # Confirm dek_hex IS NULL in SQLite dept_vault
    conn = sqlite3.connect(str(db_path))
    try:
        rows = conn.execute(
            "SELECT dek_hex, is_shredded FROM dept_vault WHERE dept = ? AND record_id = ?",
            ("MUN-CERT", rid),
        ).fetchall()
        assert len(rows) >= 1
        for dek_hex, is_shredded in rows:
            assert dek_hex is None
            assert is_shredded == 1
    finally:
        conn.close()


def test_6_key_rotation_revocation_preserves_history_and_catches_forgery(
    client_and_db: tuple[TestClient, Path]
) -> None:
    client, _ = client_and_db
    headers = _login_headers(client, "MH-ADMIN-01", "sakshi-admin-2027")

    # Rotate & revoke old key for REV-LAND
    rot = client.post(
        "/api/keys/rotate",
        headers=headers,
        json={
            "dept": "REV-LAND",
            "new_key_id": "mh-rev-land-key-2",
            "revoke_old": True,
            "reason": "Routine rotation",
        },
    )
    assert rot.status_code == 200
    assert rot.json()["status"] == "rotated"
    assert rot.json()["new_key"]["key_id"] == "mh-rev-land-key-2"

    # Historical pre-revocation record still passes Monitor audit & online verify
    audit = client.post("/api/monitor/audit").json()
    assert audit["ok"] is True

    hist_verify = client.post(
        "/api/verify/online",
        json={"record_id": "7-12/PUNE/2026/0107", "dept": "REV-LAND"},
    ).json()
    assert hist_verify["valid"] is True
    assert hist_verify["checks"]["issuer_signature"] is True

    # Post-revocation forgery attack is caught
    attack = client.post(
        "/api/redteam/attack",
        json={"attack_type": "post_revocation_forgery"},
        headers=_login_headers(client, "MH-ADMIN-01", "sakshi-admin-2027"),
    )
    assert attack.status_code == 200
    res = attack.json()
    assert res["sakshi_verdict"]["detected"] is True
    assert res["naive_verdict"]["ok"] is True


@pytest.mark.parametrize(
    "attack_type",
    [
        "backdate_entry",
        "modify_content",
        "delete_record",
        "reorder_records",
        "post_revocation_forgery",
        "split_view_fork",
    ],
)
def test_7_all_six_redteam_attacks_caught_and_restored(
    client_and_db: tuple[TestClient, Path],
    attack_type: str,
) -> None:
    client, _ = client_and_db

    resp = client.post("/api/redteam/attack", json={"attack_type": attack_type}, headers=_login_headers(client, "MH-ADMIN-01", "sakshi-admin-2027"))
    assert resp.status_code == 200
    data = resp.json()
    assert data["attack_type"] == attack_type
    assert data["sakshi_verdict"]["detected"] is True
    assert data["naive_verdict"]["ok"] is True
    assert data["can_restore"] is True

    # Restore clean state after attack
    restore = client.post("/api/redteam/restore", headers=_login_headers(client, "MH-ADMIN-01", "sakshi-admin-2027"))
    assert restore.status_code == 200
    r = restore.json()
    assert r["status"] == "restored"
    assert r["health"]["monitor_status"] == "HEALTHY"
    assert r["health"]["log_size"] == 10
    assert r["health"]["ka_log_size"] == 3


def test_8_cross_state_federation_mh_ka_anchors(client_and_db: tuple[TestClient, Path]) -> None:
    client, _ = client_and_db

    status = client.get("/api/federation/status")
    assert status.status_code == 200
    assert status.json()["anchor_count"] >= 1

    # Anchor MH -> KA
    a1 = client.post("/api/federation/anchor", json={"direction": "mh_to_ka"})
    assert a1.status_code == 200
    d1 = a1.json()
    assert d1["verified"] is True
    assert d1["source_origin"] == "sakshi.in/mh-revenue"
    assert d1["target_origin"] == "sakshi.in/ka-revenue"

    # Anchor KA -> MH
    a2 = client.post("/api/federation/anchor", json={"direction": "ka_to_mh"})
    assert a2.status_code == 200
    d2 = a2.json()
    assert d2["verified"] is True
    assert d2["source_origin"] == "sakshi.in/ka-revenue"
    assert d2["target_origin"] == "sakshi.in/mh-revenue"


def test_9_benchmark_run_10k_passes_under_2s(client_and_db: tuple[TestClient, Path]) -> None:
    client, _ = client_and_db

    resp = client.post("/api/benchmark/run", json={"records": 10000, "probes": 100}, headers=_login_headers(client, "MH-ADMIN-01", "sakshi-admin-2027"))
    assert resp.status_code == 200
    b = resp.json()
    assert b["records"] == 10000
    assert b["passed_under_2s"] is True
    assert b["build_total_s"] < 2.0


def test_qr_png_and_keys_never_expose_private_keys(client_and_db: tuple[TestClient, Path]) -> None:
    client, _ = client_and_db

    # QR PNG check
    qr_resp = client.get("/api/qr", params={"payload": "SAKSHI-TEST-PAYLOAD"})
    assert qr_resp.status_code == 200
    assert qr_resp.headers["content-type"] == "image/png"
    assert qr_resp.content.startswith(b"\x89PNG\r\n\x1a\n")

    # Demo endpoint works indirectly; also test read-only /api/log/checkpoint and /api/log/consistency
    cp_resp = client.get("/api/log/checkpoint", params={"origin": "sakshi.in/mh-revenue"})
    assert cp_resp.status_code == 200
    cp_data = cp_resp.json()
    assert cp_data["log_size"] == 10
    assert cp_data["public_key_hex"] and len(cp_data["public_key_hex"]) == 64

    cons_resp = client.get(
        "/api/log/consistency",
        params={"origin": "sakshi.in/mh-revenue", "old_size": 5, "new_size": 10},
    )
    assert cons_resp.status_code == 200
    cons = cons_resp.json()
    assert cons["old_size"] == 5 and cons["new_size"] == 10
    assert len(cons["consistency_proof"]) > 0
    assert client.get("/api/log/consistency", params={"old_size": 10, "new_size": 5}).status_code == 400

    # Keys endpoint must NEVER leak private keys
    keys_resp = client.get("/api/keys")
    assert keys_resp.status_code == 200
    body = keys_resp.json()
    assert body["count"] > 0
    forbidden_fields = {"private_key", "priv_key", "priv_hex", "private_hex", "seed", "secret"}
    for key_entry in body["keys"]:
        lower_keys = {k.lower() for k in key_entry.keys()}
        assert lower_keys.isdisjoint(forbidden_fields), f"Private key field leaked: {lower_keys & forbidden_fields}"
        assert "public_key_hex" in key_entry or "pub_hex" in key_entry


def test_rbac_auth_lifecycle_and_dept_isolation(client_and_db: tuple[TestClient, Path]) -> None:
    client, _ = client_and_db

    # Demo officers list is public
    demo = client.get("/api/auth/demo-officers")
    assert demo.status_code == 200
    assert demo.json()["count"] == 4

    # Wrong passcode rejected
    bad_login = client.post("/api/auth/login", json={"officer_id": "MH-REV-01", "passcode": "wrong-pass"})
    assert bad_login.status_code == 401

    # Unauthenticated write endpoints return 401
    unauth_issue = client.post(
        "/api/records/issue",
        json={"dept": "REV-LAND", "record_id": "7-12/NOAUTH/1", "fields": {"owner_name": "Test"}},
    )
    assert unauth_issue.status_code == 401
    assert client.post("/api/record/shred", params={"record_id": "CERT/PMC/2026/4410"}).status_code == 401
    assert client.post("/api/keys/rotate", json={"dept": "REV-LAND", "new_key_id": "mh-rev-x"}).status_code == 401
    assert client.get("/api/auth/me").status_code == 401

    # Revenue officer (REV-LAND) session
    rev_headers = _login_headers(client, "MH-REV-01", "sakshi-rev-2027")
    me = client.get("/api/auth/me", headers=rev_headers)
    assert me.status_code == 200
    assert me.json()["officer_id"] == "MH-REV-01"
    assert me.json()["allowed_depts"] == ["REV-LAND"]

    # Cross-department write is rejected with 403
    forbidden_issue = client.post(
        "/api/records/issue",
        headers=rev_headers,
        json={"dept": "RTI-REPLY", "record_id": "RTI/FORBIDDEN/1", "fields": {"subject": "Unauthorized"}},
    )
    assert forbidden_issue.status_code == 403

    # Cross-department record shred/correct/revoke rejected even via alias
    forbidden_shred = client.post(
        "/api/record/shred",
        headers=rev_headers,
        params={"record_id": "CERT/PMC/2026/4410"},
    )
    assert forbidden_shred.status_code == 403

    # Same-department write succeeds
    ok_issue = client.post(
        "/api/records/issue",
        headers=rev_headers,
        json={"dept": "REV-LAND", "record_id": "7-12/RBAC/2026/1", "fields": {"owner_name": "RBAC Check (Synthetic)"}},
    )
    assert ok_issue.status_code == 201

    # Non-admin cannot rotate LOG: key
    forbidden_log_key = client.post(
        "/api/keys/rotate",
        headers=rev_headers,
        json={"dept": "LOG:sakshi.in/mh-revenue", "new_key_id": "mh-log-key-2"},
    )
    assert forbidden_log_key.status_code == 403

    # Chief Admin can issue across all 4 departments and rotate department keys
    admin_headers = _login_headers(client, "MH-ADMIN-01", "sakshi-admin-2027")
    for idx, dept in enumerate(["REV-LAND", "RTI-REPLY", "MUN-CERT", "TENDER-PWD"]):
        r = client.post(
            "/api/records/issue",
            headers=admin_headers,
            json={"dept": dept, "record_id": f"ADMIN/{dept}/{idx}", "fields": {"note": "Admin synthetic"}},
        )
        assert r.status_code == 201, f"{dept}: {r.text}"

    admin_rot = client.post(
        "/api/keys/rotate",
        headers=admin_headers,
        json={"dept": "RTI-REPLY", "new_key_id": "mh-rti-reply-key-2", "revoke_old": False},
    )
    assert admin_rot.status_code == 200


def test_issuer_authority_metadata_seeded_issued_and_shredded(
    client_and_db: tuple[TestClient, Path]
) -> None:
    client, _ = client_and_db

    # 1. Seeded MH and KA records all include complete issuer_authority
    records = client.get("/api/records").json()["records"]
    assert len(records) == 10
    for rec in records:
        auth = rec["issuer_authority"]
        assert auth is not None
        for field in (
            "officer_id",
            "officer_name",
            "designation",
            "department_full_name",
            "office_name",
            "office_address",
            "location",
            "key_id",
        ):
            assert auth.get(field), f"Missing {field} on {rec['record_id']}"

    ka_rec = next(r for r in records if r["dept"] == "KA-BHOOMI")
    assert ka_rec["issuer_authority"]["officer_name"] == "K. Vishwanath"
    assert "Kandaya Bhavan" in ka_rec["issuer_authority"]["office_address"]

    # 2. GET /api/verify/online, POST /api/verify/online, and proof return issuer_authority
    get_v = client.get(
        "/api/verify/online",
        params={"record_id": "7-12/PUNE/2026/0042", "version": 2},
    )
    assert get_v.status_code == 200
    assert get_v.json()["issuer_authority"]["officer_name"] == "Rajesh Kulkarni"
    assert "Tehsildar" in get_v.json()["issuer_authority"]["designation"]
    assert "Bund Garden Road" in get_v.json()["issuer_authority"]["office_address"]

    post_v = client.post(
        "/api/verify/online",
        json={"record_id": "7-12/PUNE/2026/0042", "version": 2},
    )
    assert post_v.status_code == 200
    assert post_v.json()["issuer_authority"]["officer_id"] == "MH-REV-01"

    proof_v = client.get("/api/records/7-12/PUNE/2026/0042/proof")
    assert proof_v.status_code == 200
    assert proof_v.json()["issuer_authority"]["office_name"] == "Tehsildar Office, Haveli Taluka"

    # 3. Newly issued record binds to the authenticated officer persona (Dr. Anjali Rao issuing REV-LAND)
    admin_headers = _login_headers(client, "MH-ADMIN-01", "sakshi-admin-2027")
    issued = client.post(
        "/api/records/issue",
        headers=admin_headers,
        json={
            "dept": "REV-LAND",
            "record_id": "7-12/ADMIN/2026/5555",
            "fields": {"owner_name": "Sunita Jadhav (Synthetic)", "survey_number": "12/A"},
        },
    )
    assert issued.status_code == 201
    ia = issued.json()["issuer_authority"]
    assert ia["officer_id"] == "MH-ADMIN-01"
    assert ia["officer_name"] == "Dr. Anjali Rao"
    assert "Nariman Point" in ia["office_address"]
    assert ia["key_id"] == "mh-rev-land-key-1"

    # 4. Crypto-shredding removes citizen PII but preserves public issuing officer metadata
    shred = client.post("/api/records/7-12/ADMIN/2026/5555/shred", headers=admin_headers)
    assert shred.status_code == 200
    shredded_proof = client.get("/api/records/7-12/ADMIN/2026/5555/proof").json()
    assert shredded_proof["is_shredded"] is True
    assert shredded_proof["fields"] is None
    assert shredded_proof["issuer_authority"]["officer_name"] == "Dr. Anjali Rao"
    assert "Mantralaya State Trust Authority" in shredded_proof["issuer_authority"]["office_name"]


def test_geo_evidence_hash_lock_validation_zero_pii_and_shred(
    client_and_db: tuple[TestClient, Path]
) -> None:
    import base64
    import hashlib

    client, db_path = client_and_db
    rev_headers = _login_headers(client, "MH-REV-01", "sakshi-rev-2027")

    # Minimal valid 1x1 PNG bytes
    png_bytes = base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
    )
    data_url = "data:image/png;base64," + base64.b64encode(png_bytes).decode("ascii")
    valid_sha256 = hashlib.sha256(png_bytes).hexdigest()

    # 1. Valid geo_evidence issues cleanly (201) and commits only hash + geo metadata
    rid = "7-12/GEO/2026/7001"
    issue = client.post(
        "/api/records/issue",
        headers=rev_headers,
        json={
            "dept": "REV-LAND",
            "record_id": rid,
            "fields": {"owner_name": "Prasad More (Synthetic)", "survey_number": "18/2"},
            "geo_evidence": {
                "image_data_url": data_url,
                "sha256_hex": valid_sha256,
                "lat": 18.5204,
                "lng": 73.8567,
                "accuracy_m": 14.2,
                "captured_at": "2026-12-27T16:25:00+05:30",
                "location_label": "Haveli Taluka, Pune",
                "capture_mode": "camera",
            },
        },
    )
    assert issue.status_code == 201, issue.text
    ge_issue = issue.json()["geo_evidence"]
    assert ge_issue["sha256_hex"] == valid_sha256
    assert ge_issue["image_data_url"] == data_url
    assert ge_issue["shredded"] is False

    # Public log and record_geo_meta must NEVER contain raw image bytes or data URL
    conn = sqlite3.connect(str(db_path))
    try:
        pub_rows = conn.execute(
            "SELECT entry_json FROM public_log_entries WHERE record_id = ?",
            (rid,),
        ).fetchall()
        assert len(pub_rows) == 1
        assert "data:image" not in pub_rows[0][0]
        assert base64.b64encode(png_bytes).decode("ascii") not in pub_rows[0][0]

        geo_rows = conn.execute(
            "SELECT meta_json FROM record_geo_meta WHERE record_id = ?",
            (rid,),
        ).fetchall()
        assert len(geo_rows) == 1
        assert "data:image" not in geo_rows[0][0]
    finally:
        conn.close()

    # GET & POST /api/verify/online + proof return matching geo_evidence ONLY with holder_token
    holder_token = issue.json()["holder_token"]
    online_anon = client.get("/api/verify/online", params={"record_id": rid})
    assert online_anon.status_code == 200
    assert online_anon.json()["pii_unlocked"] is False
    assert online_anon.json()["geo_evidence"]["image_data_url"] is None
    assert online_anon.json()["geo_evidence"]["sha256_hex"] == valid_sha256

    online_get = client.get("/api/verify/online", params={"record_id": rid, "h": holder_token})
    assert online_get.status_code == 200
    assert online_get.json()["pii_unlocked"] is True
    assert online_get.json()["geo_evidence"]["sha256_hex"] == valid_sha256
    assert online_get.json()["geo_evidence"]["image_data_url"] == data_url

    online_post = client.post("/api/verify/online", json={"record_id": rid, "h": holder_token})
    assert online_post.status_code == 200
    assert online_post.json()["geo_evidence"]["location_label"] == "Haveli Taluka, Pune"

    proof_before = client.get(f"/api/records/{rid}/proof", params={"h": holder_token}).json()
    assert proof_before["fields"]["evidence_photo_sha256"] == valid_sha256
    assert "18.520400,73.856700" in proof_before["fields"]["evidence_geo"]

    # 2. Mismatched sha256_hex returns 400
    bad_hash = client.post(
        "/api/records/issue",
        headers=rev_headers,
        json={
            "dept": "REV-LAND",
            "record_id": "7-12/GEO/2026/7002",
            "fields": {"owner_name": "Bad Hash (Synthetic)"},
            "geo_evidence": {
                "image_data_url": data_url,
                "sha256_hex": "0" * 64,
                "lat": 18.5204,
                "lng": 73.8567,
            },
        },
    )
    assert bad_hash.status_code == 400
    assert "SHA-256 mismatch" in bad_hash.json()["detail"]

    # Invalid MIME and out-of-range coordinates return 400
    bad_mime = client.post(
        "/api/records/issue",
        headers=rev_headers,
        json={
            "dept": "REV-LAND",
            "record_id": "7-12/GEO/2026/7003",
            "fields": {"owner_name": "Bad MIME"},
            "geo_evidence": {
                "image_data_url": "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
                "lat": 18.5204,
                "lng": 73.8567,
            },
        },
    )
    assert bad_mime.status_code == 400

    bad_coords = client.post(
        "/api/records/issue",
        headers=rev_headers,
        json={
            "dept": "REV-LAND",
            "record_id": "7-12/GEO/2026/7004",
            "fields": {"owner_name": "Bad Coords"},
            "geo_evidence": {
                "image_data_url": data_url,
                "lat": 95.0,
                "lng": 73.8567,
            },
        },
    )
    assert bad_coords.status_code == 400

    # 3. DPDP shred erases photo bytes (shredded=True, image_data_url=None) while Merkle proof stays valid
    shred = client.post(f"/api/records/{rid}/shred", headers=rev_headers)
    assert shred.status_code == 200
    assert shred.json()["merkle_proof_still_valid"] is True

    proof_after = client.get(f"/api/records/{rid}/proof").json()
    assert proof_after["is_shredded"] is True
    assert proof_after["geo_evidence"]["shredded"] is True
    assert proof_after["geo_evidence"]["image_data_url"] is None
    assert proof_after["geo_evidence"]["sha256_hex"] == valid_sha256
    assert verify_inclusion(
        bytes.fromhex(proof_after["leaf_hash_hex"]),
        proof_after["leaf_index"],
        proof_after["checkpoint"]["size"],
        [bytes.fromhex(h) for h in proof_after["merkle_proof"]],
        bytes.fromhex(proof_after["checkpoint"]["root_hex"]),
    )

    online_after = client.get("/api/verify/online", params={"record_id": rid}).json()
    assert online_after["geo_evidence"]["shredded"] is True
    assert online_after["geo_evidence"]["image_data_url"] is None
    assert online_after["geo_evidence"]["sha256_hex"] == valid_sha256

