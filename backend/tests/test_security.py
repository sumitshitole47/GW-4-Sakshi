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
    ("/api/redteam/restore", None),
    ("/api/redteam/fuzz", None),
    ("/api/benchmark/run", None),
])
def test_destructive_routes_need_admin(client, path, body):
    assert client.post(path, json=body).status_code == 401
    officer = login(client, "MH-REV-01", "sakshi-rev-2027")
    assert client.post(path, json=body, headers=officer).status_code == 403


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
