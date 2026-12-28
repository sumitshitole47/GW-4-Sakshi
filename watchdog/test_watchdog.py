"""
Tests for the standalone SAKSHI Independent External Watchdog microservice.
Uses an in-memory httpx.MockTransport so it shares ZERO state with sakshi-backend.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Dict, List

import httpx
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from fastapi.testclient import TestClient

import watchdog.main as wd_main

ORIGIN = "sakshi.in/mh-revenue"
KEY_ID = "mh-log-key-1"


class FakeMerkleLog:
    """Minimal RFC 6962 tree for independent watchdog testing."""

    def __init__(self) -> None:
        self.leaves: List[bytes] = []

    def append(self, data: bytes) -> None:
        self.leaves.append(hashlib.sha256(b"\x00" + data).digest())

    @staticmethod
    def _lpt(n: int) -> int:
        return 1 << ((n - 1).bit_length() - 1)

    def _h(self, lo: int, n: int) -> bytes:
        if n == 1:
            return self.leaves[lo]
        k = self._lpt(n)
        return hashlib.sha256(b"\x01" + self._h(lo, k) + self._h(lo + k, n - k)).digest()

    def root(self, size: int | None = None) -> bytes:
        sz = len(self.leaves) if size is None else size
        if sz == 0:
            return hashlib.sha256(b"").digest()
        return self._h(0, sz)

    def consistency_proof(self, old: int, new: int | None = None) -> List[bytes]:
        nw = len(self.leaves) if new is None else new
        if old == 0 or old == nw:
            return []

        def sub(m: int, lo: int, n: int, b: bool) -> List[bytes]:
            if m == n:
                return [] if b else [self._h(lo, n)]
            k = self._lpt(n)
            if m <= k:
                return sub(m, lo, k, b) + [self._h(lo + k, n - k)]
            return sub(m - k, lo + k, n - k, False) + [self._h(lo, k)]

        return sub(old, 0, nw, True)


def _sign_cp(priv: Ed25519PrivateKey, size: int, root_hex: str, ts: int, kid: str = KEY_ID) -> Dict:
    body = wd_main.checkpoint_body(ORIGIN, kid, size, root_hex, ts)
    sig = priv.sign(body)
    return {
        "origin": ORIGIN,
        "key_id": kid,
        "size": size,
        "root_hex": root_hex,
        "ts": ts,
        "sig_hex": sig.hex(),
    }


def _make_mock_transport(state: Dict) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/log/checkpoint":
            return httpx.Response(
                200,
                json={
                    "origin": ORIGIN,
                    "checkpoint": state["checkpoint"],
                    "public_key_hex": state["public_key_hex"],
                    "log_size": state["checkpoint"]["size"],
                },
            )
        if request.url.path == "/api/log/consistency":
            old_s = int(request.url.params["old_size"])
            new_s = int(request.url.params["new_size"])
            proof = state.get("override_consistency")
            if proof is None:
                proof = [p.hex() for p in state["log"].consistency_proof(old_s, new_s)]
            return httpx.Response(
                200,
                json={
                    "origin": ORIGIN,
                    "old_size": old_s,
                    "new_size": new_s,
                    "old_root_hex": state["log"].root(old_s).hex(),
                    "new_root_hex": state["log"].root(new_s).hex(),
                    "consistency_proof": proof,
                },
            )
        return httpx.Response(404, json={"detail": "not found"})

    return httpx.MockTransport(handler)


def _pub_hex(priv: Ed25519PrivateKey) -> str:
    return priv.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw).hex()


def test_1_tofu_pin_and_honest_growth(tmp_path: Path) -> None:
    priv = Ed25519PrivateKey.generate()
    log = FakeMerkleLog()
    for i in range(4):
        log.append(f"leaf-{i}".encode())
    state = {
        "log": log,
        "public_key_hex": _pub_hex(priv),
        "checkpoint": _sign_cp(priv, 4, log.root().hex(), 1_767_000_100),
    }

    app = wd_main.create_app(
        target_url="https://sakshi.test",
        state_path=tmp_path / "wd_state.json",
        origins=[ORIGIN],
        pinned_keys={},
        transport=_make_mock_transport(state),
        auto_poll=False,
    )
    with TestClient(app) as client:
        h = client.get("/api/watchdog/health").json()
        assert h["status"] == "ok"
        assert h["current_status"] == "HEALTHY"
        assert h["auto_poll_enabled"] is False
        assert h["poll_interval_seconds"] == 300
        assert h["mode"] == "independent-external"
        assert h["pinned_mode"] == "tofu_pinned"

        # 1. First poll pins key via TOFU and verifies Ed25519 checkpoint
        p1 = client.post("/api/watchdog/poll").json()
        assert p1["ok"] is True
        assert p1["status"] == "HEALTHY"
        assert p1["alert_count"] == 0
        assert p1["verified_checkpoints"][ORIGIN]["size"] == 4

        # 2. Honest append-only growth verifies RFC 6962 consistency proof
        for i in range(4, 7):
            log.append(f"leaf-{i}".encode())
        state["checkpoint"] = _sign_cp(priv, 7, log.root().hex(), 1_767_000_200)
        p2 = client.post("/api/watchdog/poll").json()
        assert p2["ok"] is True
        assert p2["status"] == "HEALTHY"
        assert p2["verified_checkpoints"][ORIGIN]["size"] == 7

        # State persisted on disk
        persisted = json.loads((tmp_path / "wd_state.json").read_text(encoding="utf-8"))
        assert persisted["pinned_keys"][ORIGIN]["public_key_hex"] == _pub_hex(priv)
        assert len(persisted["audit_history"]) == 2


def test_2_detects_fork_rollback_broken_consistency_and_key_swap(tmp_path: Path) -> None:
    priv = Ed25519PrivateKey.generate()
    log = FakeMerkleLog()
    for i in range(5):
        log.append(f"leaf-{i}".encode())
    state = {
        "log": log,
        "public_key_hex": _pub_hex(priv),
        "checkpoint": _sign_cp(priv, 5, log.root().hex(), 1_767_000_100),
    }

    app = wd_main.create_app(
        target_url="https://sakshi.test",
        state_path=tmp_path / "wd_alerts.json",
        origins=[ORIGIN],
        pinned_keys={ORIGIN: _pub_hex(priv)},
        transport=_make_mock_transport(state),
        auto_poll=False,
    )
    with TestClient(app) as client:
        assert client.get("/api/watchdog/health").json()["pinned_mode"] == "env_pinned"
        assert client.post("/api/watchdog/poll").json()["ok"] is True

        # A. Same-size root equivocation (Split-View)
        fake_root = hashlib.sha256(b"forked-root").hexdigest()
        state["checkpoint"] = _sign_cp(priv, 5, fake_root, 1_767_000_110)
        p_fork = client.post("/api/watchdog/poll").json()
        assert p_fork["ok"] is False
        assert p_fork["results"][0]["alert"] == "SPLIT_VIEW_EQUIVOCATION"

        # B. Rollback (size shrank from 5 -> 3)
        state["checkpoint"] = _sign_cp(priv, 3, log.root(3).hex(), 1_767_000_120)
        p_roll = client.post("/api/watchdog/poll").json()
        assert p_roll["ok"] is False
        assert p_roll["results"][0]["alert"] == "ROLLBACK_DETECTED"

        # C. Broken RFC 6962 consistency proof on growth (5 -> 6)
        log.append(b"leaf-5")
        state["checkpoint"] = _sign_cp(priv, 6, log.root().hex(), 1_767_000_130)
        state["override_consistency"] = [hashlib.sha256(b"bad-sibling").hexdigest()]
        p_cons = client.post("/api/watchdog/poll").json()
        assert p_cons["ok"] is False
        assert p_cons["results"][0]["alert"] == "BROKEN_CONSISTENCY_PROOF"

        # D. Key substitution attack
        rogue_priv = Ed25519PrivateKey.generate()
        state["public_key_hex"] = _pub_hex(rogue_priv)
        state["checkpoint"] = _sign_cp(rogue_priv, 6, log.root().hex(), 1_767_000_140)
        p_key = client.post("/api/watchdog/poll").json()
        assert p_key["ok"] is False
        assert p_key["results"][0]["alert"] == "KEY_SUBSTITUTION"
        assert p_key["status"] == "ALERT"
        assert p_key["current_status"] == "ALERT"
        assert p_key["active_alert_count"] == 1
        assert p_key["alert_count"] == 4


def test_3_alert_recovery_returns_healthy_and_keeps_history(tmp_path: Path) -> None:
    priv = Ed25519PrivateKey.generate()
    log = FakeMerkleLog()
    for i in range(5):
        log.append(f"leaf-{i}".encode())
    clean_cp = _sign_cp(priv, 5, log.root().hex(), 1_767_000_100)
    state = {
        "log": log,
        "public_key_hex": _pub_hex(priv),
        "checkpoint": clean_cp,
    }

    app = wd_main.create_app(
        target_url="https://sakshi.test",
        state_path=tmp_path / "wd_recover.json",
        origins=[ORIGIN],
        pinned_keys={ORIGIN: _pub_hex(priv)},
        transport=_make_mock_transport(state),
        auto_poll=False,
    )
    with TestClient(app) as client:
        # 1. Clean initial poll
        p1 = client.post("/api/watchdog/poll").json()
        assert p1["current_status"] == "HEALTHY"
        assert p1["active_alert_count"] == 0

        # 2. Trigger split-view alert
        state["checkpoint"] = _sign_cp(priv, 5, hashlib.sha256(b"bad-root").hexdigest(), 1_767_000_110)
        p2 = client.post("/api/watchdog/poll").json()
        assert p2["ok"] is False
        assert p2["current_status"] == "ALERT"
        assert p2["active_alert_count"] == 1
        assert len(p2["alerts"]) == 1
        assert p2["alerts"][0]["resolved_at"] is None

        # 3. Restore clean checkpoint -> current_status returns to HEALTHY while alert remains in history with resolved_at
        state["checkpoint"] = clean_cp
        p3 = client.post("/api/watchdog/poll").json()
        assert p3["ok"] is True
        assert p3["current_status"] == "HEALTHY"
        assert p3["status"] == "HEALTHY"
        assert p3["active_alert_count"] == 0
        assert p3["active_alerts"] == []
        assert len(p3["alert_history"]) == 1
        assert p3["alert_history"][0]["alert"] == "SPLIT_VIEW_EQUIVOCATION"
        assert p3["alert_history"][0]["resolved_at"] is not None

        st = client.get("/api/watchdog/status").json()
        assert st["current_status"] == "HEALTHY"
        assert st["alert_history"][0]["resolved_at"] is not None
