"""
SAKSHI Independent External Watchdog Microservice.

Shares ZERO database, ZERO private keys, and ZERO memory with `sakshi-backend`.
Polls `SAKSHI_TARGET_URL` purely over HTTP, maintains its own pinned/TOFU key
registry and verified checkpoint state in a local JSON file, verifies Ed25519
checkpoint signatures independently, and verifies RFC 6962 append-only
consistency proofs across every tree growth.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence

import httpx
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware

logger = logging.getLogger("sakshi.watchdog")

DEFAULT_TARGET_URL = "http://127.0.0.1:8000"
DEFAULT_ORIGINS = ("sakshi.in/mh-revenue", "sakshi.in/ka-revenue")
DEFAULT_STATE_PATH = Path(__file__).resolve().parent / "data" / "watchdog_state.json"
DEFAULT_POLL_INTERVAL_SECONDS = 300
MIN_POLL_INTERVAL_SECONDS = 15
INITIAL_POLL_DELAY_SECONDS = 5
EMPTY_ROOT = hashlib.sha256(b"").digest()
MAX_HISTORY = 50


# ---------------------------------------------------------------------------
# Self-Contained RFC 6962 & Ed25519 Verification (zero backend imports)
# ---------------------------------------------------------------------------
def _node_hash(left: bytes, right: bytes) -> bytes:
    return hashlib.sha256(b"\x01" + left + right).digest()


def _is_hash32(val: Any) -> bool:
    return isinstance(val, (bytes, bytearray)) and len(val) == 32


def verify_consistency(
    old: int,
    new: int,
    old_root: bytes,
    new_root: bytes,
    proof: Sequence[bytes],
) -> bool:
    """RFC 9162 section 2.1.4.2 append-only consistency proof verification."""
    if not isinstance(old, int) or not isinstance(new, int) or isinstance(old, bool) or isinstance(new, bool):
        return False
    if old < 0 or new < 0 or old > new:
        return False
    if not _is_hash32(old_root) or not _is_hash32(new_root):
        return False
    if any(not _is_hash32(p) for p in proof):
        return False

    if old == 0:
        return len(proof) == 0 and bytes(old_root) == EMPTY_ROOT
    if old == new:
        return len(proof) == 0 and bytes(old_root) == bytes(new_root)

    proof_list = [bytes(p) for p in proof]
    if (old & (old - 1)) == 0:
        proof_list = [bytes(old_root)] + proof_list
    if not proof_list:
        return False

    fn, sn = old - 1, new - 1
    while fn & 1:
        fn >>= 1
        sn >>= 1
    fr = sr = proof_list[0]
    for c in proof_list[1:]:
        if sn == 0:
            return False
        if (fn & 1) or fn == sn:
            fr = _node_hash(c, fr)
            sr = _node_hash(c, sr)
            if not (fn & 1):
                while not (fn & 1) and fn != 0:
                    fn >>= 1
                    sn >>= 1
        else:
            sr = _node_hash(sr, c)
        fn >>= 1
        sn >>= 1
    return sn == 0 and fr == bytes(old_root) and sr == bytes(new_root)


def checkpoint_body(origin: str, key_id: str, size: int, root_hex: str, ts: int) -> bytes:
    return (
        f"sakshi/v1\n{origin}\n{key_id}\n{size}\n{root_hex.lower()}\n{ts}\n"
    ).encode("ascii")


def verify_checkpoint_sig(
    origin: str,
    key_id: str,
    size: int,
    root_hex: str,
    ts: int,
    sig_hex: str,
    pub_hex: str,
) -> bool:
    try:
        pub = Ed25519PublicKey.from_public_bytes(bytes.fromhex(pub_hex))
        sig = bytes.fromhex(sig_hex)
        if len(sig) != 64:
            return False
        body = checkpoint_body(origin, key_id, int(size), root_hex, int(ts))
        pub.verify(sig, body)
        return True
    except (ValueError, UnicodeEncodeError, InvalidSignature):
        return False


def _parse_pinned_keys(raw_json: Optional[str]) -> Dict[str, str]:
    if not raw_json or not raw_json.strip():
        return {}
    parsed = json.loads(raw_json)
    if not isinstance(parsed, dict):
        raise ValueError("PINNED_LOG_KEYS_JSON must be a JSON object mapping origin -> public_key_hex")
    out: Dict[str, str] = {}
    for k, v in parsed.items():
        if isinstance(k, str) and isinstance(v, str) and len(v.strip()) == 64:
            out[k.strip()] = v.strip().lower()
    return out


# ---------------------------------------------------------------------------
# Independent Watchdog State Store
# ---------------------------------------------------------------------------
class WatchdogService:
    """Thread-safe external auditor with its own JSON state file."""

    def __init__(
        self,
        target_url: str,
        state_path: Path,
        origins: Sequence[str],
        pinned_keys: Optional[Dict[str, str]] = None,
        transport: Optional[httpx.BaseTransport] = None,
        auto_poll_enabled: bool = True,
        poll_interval_seconds: int = DEFAULT_POLL_INTERVAL_SECONDS,
    ) -> None:
        self.target_url = target_url.rstrip("/")
        self.state_path = Path(state_path)
        self.state_path.parent.mkdir(parents=True, exist_ok=True)
        self.origins = list(origins)
        self.env_pinned_keys: Dict[str, str] = {
            k: v.lower() for k, v in (pinned_keys or {}).items()
        }
        self.pinned_mode = "env_pinned" if self.env_pinned_keys else "tofu_pinned"
        self.auto_poll_enabled = bool(auto_poll_enabled)
        self.poll_interval_seconds = max(MIN_POLL_INTERVAL_SECONDS, int(poll_interval_seconds))
        self._transport = transport
        self._lock = threading.RLock()
        self.state: Dict[str, Any] = self._load_state()

    def _default_state(self) -> Dict[str, Any]:
        return {
            "pinned_keys": {},
            "verified_checkpoints": {},
            "active_alerts": {},
            "alerts": [],
            "audit_history": [],
            "last_check_at": None,
        }

    def _load_state(self) -> Dict[str, Any]:
        if not self.state_path.exists():
            return self._default_state()
        try:
            data = json.loads(self.state_path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                base = self._default_state()
                base.update(data)
                if not isinstance(base.get("active_alerts"), dict):
                    base["active_alerts"] = {}
                return base
        except Exception:
            pass
        return self._default_state()

    def _save_state(self) -> None:
        tmp = self.state_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.state, indent=2, sort_keys=True), encoding="utf-8")
        os.replace(tmp, self.state_path)

    def _record_alert(self, origin: str, alert_type: str, detail: str, extra: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        alert = {
            "origin": origin,
            "alert": alert_type,
            "detail": detail,
            "detected_at": int(time.time()),
            "resolved_at": None,
            **(extra or {}),
        }
        self.state["alerts"].append(alert)
        if len(self.state["alerts"]) > MAX_HISTORY:
            self.state["alerts"] = self.state["alerts"][-MAX_HISTORY:]
        self.state["active_alerts"][origin] = alert
        return alert

    def _resolve_origin_alerts(self, origin: str, resolved_at: int) -> None:
        if origin in self.state["active_alerts"]:
            del self.state["active_alerts"][origin]
        for item in self.state["alerts"]:
            if item.get("origin") == origin and item.get("resolved_at") is None:
                item["resolved_at"] = resolved_at

    def _append_history(self, entry: Dict[str, Any]) -> None:
        self.state["audit_history"].append(entry)
        if len(self.state["audit_history"]) > MAX_HISTORY:
            self.state["audit_history"] = self.state["audit_history"][-MAX_HISTORY:]

    def health(self) -> Dict[str, Any]:
        with self._lock:
            active_count = len(self.state.get("active_alerts", {}))
            return {
                "status": "ok",
                "current_status": "ALERT" if active_count else "HEALTHY",
                "mode": "independent-external",
                "target_url": self.target_url,
                "pinned_mode": self.pinned_mode,
                "auto_poll_enabled": self.auto_poll_enabled,
                "poll_interval_seconds": self.poll_interval_seconds,
                "last_check_at": self.state.get("last_check_at"),
                "active_alert_count": active_count,
                "alert_count": len(self.state.get("alerts", [])),
            }

    def status(self) -> Dict[str, Any]:
        with self._lock:
            alerts = list(self.state.get("alerts", []))
            active_alerts = list(self.state.get("active_alerts", {}).values())
            current_status = "ALERT" if active_alerts else "HEALTHY"
            return {
                "status": current_status,
                "current_status": current_status,
                "mode": "independent-external",
                "target_url": self.target_url,
                "pinned_mode": self.pinned_mode,
                "auto_poll_enabled": self.auto_poll_enabled,
                "poll_interval_seconds": self.poll_interval_seconds,
                "origins": list(self.origins),
                "pinned_keys": dict(self.state.get("pinned_keys", {})),
                "verified_checkpoints": dict(self.state.get("verified_checkpoints", {})),
                "active_alerts": active_alerts,
                "active_alert_count": len(active_alerts),
                "alerts": alerts,
                "alert_history": alerts,
                "alert_count": len(alerts),
                "audit_history": list(self.state.get("audit_history", []))[-MAX_HISTORY:],
                "last_check_at": self.state.get("last_check_at"),
            }

    def _audit_single_origin(self, client: httpx.Client, origin: str) -> Dict[str, Any]:
        now = int(time.time())
        try:
            cp_resp = client.get(f"{self.target_url}/api/log/checkpoint", params={"origin": origin})
            cp_resp.raise_for_status()
            bundle = cp_resp.json()
        except Exception as exc:
            detail = f"Failed to reach target log checkpoint for '{origin}': {exc}"
            alert = self._record_alert(origin, "TARGET_UNREACHABLE", detail)
            result = {"origin": origin, "ok": False, "alert": alert["alert"], "detail": detail, "checked_at": now}
            self._append_history(result)
            return result

        cp = bundle.get("checkpoint") or {}
        observed_pub_hex = str(bundle.get("public_key_hex") or "").strip().lower()
        key_id = str(cp.get("key_id") or "")
        size = int(cp.get("size", -1))
        root_hex = str(cp.get("root_hex") or "").strip().lower()
        ts = int(cp.get("ts", -1))
        sig_hex = str(cp.get("sig_hex") or "").strip().lower()

        if len(observed_pub_hex) != 64 or len(root_hex) != 64 or size < 0 or ts < 0:
            detail = f"Malformed checkpoint response from target for '{origin}'."
            alert = self._record_alert(origin, "MALFORMED_CHECKPOINT", detail)
            result = {"origin": origin, "ok": False, "alert": alert["alert"], "detail": detail, "checked_at": now}
            self._append_history(result)
            return result

        # 1. Key pinning (ENV-pinned takes precedence; otherwise TOFU on first poll)
        pinned_entry = self.state["pinned_keys"].get(origin)
        if origin in self.env_pinned_keys:
            expected_pub_hex = self.env_pinned_keys[origin]
            source = "env_pinned"
            if observed_pub_hex != expected_pub_hex:
                detail = (
                    f"KEY SUBSTITUTION DETECTED for '{origin}': target served {observed_pub_hex[:12]}…, "
                    f"expected env-pinned {expected_pub_hex[:12]}…."
                )
                alert = self._record_alert(
                    origin,
                    "KEY_SUBSTITUTION",
                    detail,
                    {"expected_key": expected_pub_hex, "observed_key": observed_pub_hex},
                )
                result = {"origin": origin, "ok": False, "alert": alert["alert"], "detail": detail, "checked_at": now}
                self._append_history(result)
                return result
        elif pinned_entry is not None:
            expected_pub_hex = str(pinned_entry["public_key_hex"]).lower()
            source = str(pinned_entry.get("source") or "tofu_pinned")
            if observed_pub_hex != expected_pub_hex:
                detail = (
                    f"KEY SUBSTITUTION DETECTED for '{origin}': target served {observed_pub_hex[:12]}…, "
                    f"expected TOFU-pinned {expected_pub_hex[:12]}…."
                )
                alert = self._record_alert(
                    origin,
                    "KEY_SUBSTITUTION",
                    detail,
                    {"expected_key": expected_pub_hex, "observed_key": observed_pub_hex},
                )
                result = {"origin": origin, "ok": False, "alert": alert["alert"], "detail": detail, "checked_at": now}
                self._append_history(result)
                return result
        else:
            expected_pub_hex = observed_pub_hex
            source = "tofu_pinned"

        # 2. Verify Ed25519 checkpoint signature independently
        if not verify_checkpoint_sig(origin, key_id, size, root_hex, ts, sig_hex, expected_pub_hex):
            detail = f"Invalid Ed25519 checkpoint signature for '{origin}' (size={size}, key_id={key_id})."
            alert = self._record_alert(origin, "INVALID_SIGNATURE", detail)
            result = {"origin": origin, "ok": False, "alert": alert["alert"], "detail": detail, "checked_at": now}
            self._append_history(result)
            return result

        # Persist pin once signature is valid
        if origin not in self.state["pinned_keys"]:
            self.state["pinned_keys"][origin] = {
                "public_key_hex": expected_pub_hex,
                "key_id": key_id,
                "source": source,
                "pinned_at": now,
            }

        prev = self.state["verified_checkpoints"].get(origin)
        if prev is not None:
            prev_size = int(prev["size"])
            prev_root_hex = str(prev["root_hex"]).lower()
            prev_ts = int(prev["ts"])

            # 3. Monotonic tree_size check (Rollback)
            if size < prev_size:
                detail = f"ROLLBACK DETECTED for '{origin}': tree size shrank from {prev_size} to {size}."
                alert = self._record_alert(
                    origin,
                    "ROLLBACK_DETECTED",
                    detail,
                    {"prev_size": prev_size, "new_size": size, "prev_root": prev_root_hex, "new_root": root_hex},
                )
                result = {"origin": origin, "ok": False, "alert": alert["alert"], "detail": detail, "checked_at": now}
                self._append_history(result)
                return result

            # 4. Same-size root equality (Split-View Equivocation)
            if size == prev_size and root_hex != prev_root_hex:
                detail = (
                    f"SPLIT-VIEW EQUIVOCATION for '{origin}': size {size} previously had root "
                    f"{prev_root_hex[:12]}…, now shows {root_hex[:12]}…."
                )
                alert = self._record_alert(
                    origin,
                    "SPLIT_VIEW_EQUIVOCATION",
                    detail,
                    {"size": size, "prev_root": prev_root_hex, "new_root": root_hex},
                )
                result = {"origin": origin, "ok": False, "alert": alert["alert"], "detail": detail, "checked_at": now}
                self._append_history(result)
                return result

            # 5. Monotonic timestamp check
            if ts < prev_ts:
                detail = f"TIMESTAMP ROLLBACK for '{origin}': checkpoint ts moved backward ({prev_ts} -> {ts})."
                alert = self._record_alert(origin, "TIMESTAMP_ROLLBACK", detail)
                result = {"origin": origin, "ok": False, "alert": alert["alert"], "detail": detail, "checked_at": now}
                self._append_history(result)
                return result

            # 6. Append-only RFC 6962 consistency proof check when tree grew
            if size > prev_size:
                try:
                    cons_resp = client.get(
                        f"{self.target_url}/api/log/consistency",
                        params={"origin": origin, "old_size": prev_size, "new_size": size},
                    )
                    cons_resp.raise_for_status()
                    cons_data = cons_resp.json()
                    proof_bytes = [bytes.fromhex(h) for h in cons_data.get("consistency_proof", [])]
                except Exception as exc:
                    detail = f"Failed to fetch RFC 6962 consistency proof ({prev_size} -> {size}) for '{origin}': {exc}"
                    alert = self._record_alert(origin, "CONSISTENCY_FETCH_FAILED", detail)
                    result = {"origin": origin, "ok": False, "alert": alert["alert"], "detail": detail, "checked_at": now}
                    self._append_history(result)
                    return result

                ok_cons = verify_consistency(
                    prev_size,
                    size,
                    bytes.fromhex(prev_root_hex),
                    bytes.fromhex(root_hex),
                    proof_bytes,
                )
                if not ok_cons:
                    detail = (
                        f"BROKEN CONSISTENCY PROOF for '{origin}': log did NOT extend honestly "
                        f"from size {prev_size} to {size}."
                    )
                    alert = self._record_alert(
                        origin,
                        "BROKEN_CONSISTENCY_PROOF",
                        detail,
                        {"prev_size": prev_size, "new_size": size, "prev_root": prev_root_hex, "new_root": root_hex},
                    )
                    result = {"origin": origin, "ok": False, "alert": alert["alert"], "detail": detail, "checked_at": now}
                    self._append_history(result)
                    return result

        # Record newly verified checkpoint & resolve any prior active alert for this origin
        self._resolve_origin_alerts(origin, now)
        self.state["verified_checkpoints"][origin] = {
            "origin": origin,
            "key_id": key_id,
            "size": size,
            "root_hex": root_hex,
            "ts": ts,
            "sig_hex": sig_hex,
            "public_key_hex": expected_pub_hex,
            "verified_at": now,
        }
        detail = (
            f"Verified '{origin}' size={size} root={root_hex[:12]}… ({source})"
            if prev is None
            else f"Verified append-only growth for '{origin}' {prev['size']} -> {size} ({source})"
        )
        result = {
            "origin": origin,
            "ok": True,
            "alert": None,
            "size": size,
            "root_hex": root_hex,
            "pinned_mode": source,
            "detail": detail,
            "checked_at": now,
        }
        self._append_history(result)
        return result

    def poll(self, origin: Optional[str] = None) -> Dict[str, Any]:
        with self._lock:
            targets = [origin] if origin else list(self.origins)
            results: List[Dict[str, Any]] = []
            with httpx.Client(timeout=10.0, transport=self._transport) as client:
                for target in targets:
                    results.append(self._audit_single_origin(client, target))
            self.state["last_check_at"] = int(time.time())
            self._save_state()
            all_ok = all(r["ok"] for r in results)
            active_alerts = list(self.state.get("active_alerts", {}).values())
            current_status = "ALERT" if active_alerts else "HEALTHY"
            return {
                "ok": all_ok,
                "status": current_status,
                "current_status": current_status,
                "mode": "independent-external",
                "pinned_mode": self.pinned_mode,
                "auto_poll_enabled": self.auto_poll_enabled,
                "poll_interval_seconds": self.poll_interval_seconds,
                "results": results,
                "active_alerts": active_alerts,
                "active_alert_count": len(active_alerts),
                "alerts": list(self.state["alerts"]),
                "alert_history": list(self.state["alerts"]),
                "alert_count": len(self.state["alerts"]),
                "verified_checkpoints": dict(self.state["verified_checkpoints"]),
                "last_check_at": self.state["last_check_at"],
            }


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def create_app(
    target_url: Optional[str] = None,
    state_path: Optional[Path] = None,
    origins: Optional[Sequence[str]] = None,
    pinned_keys: Optional[Dict[str, str]] = None,
    transport: Optional[httpx.BaseTransport] = None,
    auto_poll: Optional[bool] = None,
    poll_interval_seconds: Optional[int] = None,
) -> FastAPI:
    resolved_target = target_url or os.getenv("SAKSHI_TARGET_URL", DEFAULT_TARGET_URL)
    resolved_state = Path(state_path or os.getenv("WATCHDOG_STATE_PATH", str(DEFAULT_STATE_PATH)))
    env_origins = os.getenv("SAKSHI_WATCHDOG_ORIGINS", "")
    resolved_origins = list(origins) if origins else (
        [o.strip() for o in env_origins.split(",") if o.strip()] or list(DEFAULT_ORIGINS)
    )
    resolved_pins = pinned_keys if pinned_keys is not None else _parse_pinned_keys(
        os.getenv("PINNED_LOG_KEYS_JSON")
    )
    resolved_auto_poll = _env_bool("WATCHDOG_AUTO_POLL", True) if auto_poll is None else bool(auto_poll)
    if poll_interval_seconds is not None:
        resolved_interval = max(MIN_POLL_INTERVAL_SECONDS, int(poll_interval_seconds))
    else:
        try:
            raw_interval = int(os.getenv("WATCHDOG_POLL_INTERVAL_SECONDS", str(DEFAULT_POLL_INTERVAL_SECONDS)))
        except ValueError:
            raw_interval = DEFAULT_POLL_INTERVAL_SECONDS
        resolved_interval = max(MIN_POLL_INTERVAL_SECONDS, raw_interval)

    service = WatchdogService(
        target_url=resolved_target,
        state_path=resolved_state,
        origins=resolved_origins,
        pinned_keys=resolved_pins,
        transport=transport,
        auto_poll_enabled=resolved_auto_poll,
        poll_interval_seconds=resolved_interval,
    )

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        task: Optional[asyncio.Task[None]] = None

        async def _poll_loop() -> None:
            try:
                await asyncio.sleep(INITIAL_POLL_DELAY_SECONDS)
                while True:
                    try:
                        await asyncio.to_thread(service.poll)
                    except Exception as exc:
                        logger.warning("Background watchdog poll failed: %s", exc)
                    await asyncio.sleep(service.poll_interval_seconds)
            except asyncio.CancelledError:
                logger.info("Watchdog background poll loop stopped.")
                raise

        if service.auto_poll_enabled:
            task = asyncio.create_task(_poll_loop())
        try:
            yield
        finally:
            if task is not None:
                task.cancel()
                try:
                    await task
                except asyncio.CancelledError:
                    raise

    watchdog_app = FastAPI(
        title="SAKSHI Independent Watchdog",
        version="1.0.0",
        description="Zero-shared-infrastructure external witness node for SAKSHI transparency logs.",
        lifespan=lifespan,
    )

    raw_cors = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
    parsed_cors = [o.strip() for o in raw_cors.split(",") if o.strip()]
    if raw_cors.strip() == "*" or "*" in parsed_cors:
        allow_origins, allow_creds = ["*"], False
    else:
        allow_origins, allow_creds = parsed_cors, True

    watchdog_app.add_middleware(
        CORSMiddleware,
        allow_origins=allow_origins,
        allow_credentials=allow_creds,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @watchdog_app.get("/api/watchdog/health")
    def get_watchdog_health() -> Dict[str, Any]:
        return service.health()

    @watchdog_app.get("/api/watchdog/status")
    def get_watchdog_status() -> Dict[str, Any]:
        return service.status()

    @watchdog_app.post("/api/watchdog/poll")
    def post_watchdog_poll(origin: Optional[str] = Query(default=None)) -> Dict[str, Any]:
        return service.poll(origin=origin)

    return watchdog_app


app = create_app()
