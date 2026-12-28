"""
SakshiEngine: orchestrates dual independent state transparency logs
(Maharashtra + Karnataka), KeyRegistry, MerkleLog, SparseMerkleTree,
independent Monitor instances, NaiveChecker comparison, and Red-Team attacks.
"""
from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
import math
import os
import secrets
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from core.checkpoints import (
    Checkpoint,
    gossip_compare,
    sign_checkpoint,
    verify_checkpoint,
)
from core.federation import anchor_checkpoint_into_peer_log, verify_cross_anchor
from core.keys import KeyRegistry, priv_from_bytes, priv_to_bytes
from core.merkle import MerkleLog, leaf_hash, verify_inclusion
from core.monitor import Monitor
from core.records import (
    RECORD_STATUSES,
    check_version_chain,
    compute_record_commit,
    create_disclosure_bundle,
    decrypt_vault_payload,
    encrypt_vault_payload,
    generate_field_salts,
    sign_and_make_entry,
    signing_payload_for_entry,
    verify_disclosure_bundle,
)
from core.smt import SparseMerkleTree, smt_key, smt_value, verify_smt_proof

from .db import SakshiDB
from .seed import seed_initial_data

MH_ORIGIN = "sakshi.in/mh-revenue"
KA_ORIGIN = "sakshi.in/ka-revenue"

MH_DEPARTMENTS = ("REV-LAND", "MUN-CERT", "RTI-REPLY", "TENDER-PWD")
KA_DEPARTMENTS = ("KA-BHOOMI",)

VALID_ATTACK_TYPES = (
    "backdate_entry",
    "modify_content",
    "delete_record",
    "reorder_records",
    "post_revocation_forgery",
    "split_view_fork",
)

ALLOWED_GEO_IMAGE_PREFIXES = (
    "data:image/jpeg;base64,",
    "data:image/png;base64,",
    "data:image/webp;base64,",
)
MAX_GEO_IMAGE_BYTES = 300 * 1024  # 300 KB


def validate_and_normalize_geo_evidence(
    raw: Dict[str, Any],
) -> Tuple[Dict[str, Any], str]:
    """
    Validate officer-attested geo-tagged photo evidence.
    Returns (public_meta_without_image, validated_image_data_url).
    Raises ValueError on malformed/oversized image, bad coordinates, or SHA-256 mismatch.
    """
    image_data_url = raw.get("image_data_url")
    if not isinstance(image_data_url, str) or not image_data_url.strip():
        raise ValueError("geo_evidence.image_data_url is required")
    image_data_url = image_data_url.strip()

    matched_prefix = next(
        (p for p in ALLOWED_GEO_IMAGE_PREFIXES if image_data_url.startswith(p)),
        None,
    )
    if matched_prefix is None:
        raise ValueError(
            "Invalid photo format. Allowed MIME types: image/jpeg, image/png, image/webp (base64 data URL)."
        )

    b64_part = image_data_url[len(matched_prefix) :]
    if not b64_part:
        raise ValueError("Empty base64 image payload.")
    try:
        raw_bytes = base64.b64decode(b64_part, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError(f"Malformed base64 image payload: {exc}") from exc

    if len(raw_bytes) == 0:
        raise ValueError("Decoded image payload is empty.")
    if len(raw_bytes) > MAX_GEO_IMAGE_BYTES:
        raise ValueError(
            f"Photo exceeds maximum allowed size of 300 KB (got {len(raw_bytes) / 1024:.1f} KB)."
        )

    computed_sha256 = hashlib.sha256(raw_bytes).hexdigest()
    provided_sha256 = raw.get("sha256_hex")
    if provided_sha256 is not None and str(provided_sha256).strip() != "":
        normalized_provided = str(provided_sha256).strip().lower()
        if len(normalized_provided) != 64 or not all(
            ch in "0123456789abcdef" for ch in normalized_provided
        ):
            raise ValueError("Photo SHA-256 must be a 64-character hex string.")
        if normalized_provided != computed_sha256:
            raise ValueError("Photo SHA-256 mismatch")

    try:
        lat = float(raw["lat"])
        lng = float(raw["lng"])
    except (KeyError, TypeError, ValueError) as exc:
        raise ValueError("Valid numeric lat and lng coordinates are required.") from exc
    if not math.isfinite(lat) or not (-90.0 <= lat <= 90.0):
        raise ValueError("Latitude must be between -90 and 90.")
    if not math.isfinite(lng) or not (-180.0 <= lng <= 180.0):
        raise ValueError("Longitude must be between -180 and 180.")

    accuracy_raw = raw.get("accuracy_m")
    accuracy_m: Optional[float] = None
    if accuracy_raw is not None:
        try:
            acc_val = float(accuracy_raw)
        except (TypeError, ValueError) as exc:
            raise ValueError("accuracy_m must be numeric.") from exc
        if not math.isfinite(acc_val) or acc_val < 0:
            raise ValueError("accuracy_m must be a non-negative finite number.")
        accuracy_m = round(acc_val, 2)

    captured_at = str(raw.get("captured_at") or "").strip()
    if not captured_at:
        captured_at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    location_label = str(raw.get("location_label") or "").strip()[:160]
    capture_mode = str(raw.get("capture_mode") or "upload").strip().lower()
    if capture_mode not in ("camera", "upload"):
        capture_mode = "upload"

    meta: Dict[str, Any] = {
        "sha256_hex": computed_sha256,
        "lat": round(lat, 6),
        "lng": round(lng, 6),
        "accuracy_m": accuracy_m,
        "captured_at": captured_at,
        "location_label": location_label,
        "capture_mode": capture_mode,
        "size_bytes": len(raw_bytes),
    }
    return meta, image_data_url


def _format_evidence_geo(meta: Dict[str, Any]) -> str:
    parts = [f"{meta['lat']:.6f},{meta['lng']:.6f}"]
    if meta.get("accuracy_m") is not None:
        parts.append(f"±{meta['accuracy_m']}m")
    if meta.get("location_label"):
        parts.append(str(meta["location_label"]))
    if meta.get("captured_at"):
        parts.append(str(meta["captured_at"]))
    return " | ".join(parts)


def _dept_to_origin(dept: str) -> str:
    if dept in MH_DEPARTMENTS:
        return MH_ORIGIN
    if dept in KA_DEPARTMENTS:
        return KA_ORIGIN
    raise ValueError(f"Unknown department '{dept}'. Valid: {MH_DEPARTMENTS + KA_DEPARTMENTS}")


class NaiveChecker:
    """
    Baseline comparison checker modeling a typical "signed DB" portal WITHOUT:
      - independent leaf mirror / witness checkpoints
      - Merkle inclusion / consistency verification
      - Sparse Merkle Tree latest-version checks
      - key revocation timestamp enforcement
      - offline QR-gossip equivocation detection
    """

    @staticmethod
    def check_entries(entries: List[bytes], key_registry: KeyRegistry) -> Dict[str, Any]:
        """Naive DB check: only verifies rows are valid JSON and raw Ed25519 signature parses."""
        if not entries:
            return {"ok": False, "verdict": "EMPTY_DB", "reason": "No rows found in database."}
        for i, raw in enumerate(entries):
            try:
                e = json.loads(raw.decode("utf-8"))
            except Exception:
                return {"ok": False, "verdict": "MALFORMED_ROW", "reason": f"Row {i} is not valid JSON."}
            if e.get("status") == "FEDERATION_ANCHOR":
                continue
            dept = e.get("dept")
            kid = e.get("kid")
            isig = e.get("isig", "")
            if not dept or not kid or not isig:
                return {"ok": False, "verdict": "MISSING_SIG", "reason": f"Row {i} missing signature field."}
            pub = key_registry.get_public_key(dept, kid)
            if pub is None:
                return {"ok": False, "verdict": "UNKNOWN_KEY", "reason": f"Row {i} unknown key {kid}."}
            # Intentionally naive: checks raw signature WITHOUT revocation date, prev-chain, or mirror!
            payload = signing_payload_for_entry(
                dept, e["rid"], e["v"], e["status"], e["commit"], e["prev"], e["at"], kid
            )
            try:
                pub.verify(bytes.fromhex(isig), payload)
            except Exception:
                return {"ok": False, "verdict": "BAD_SIG", "reason": f"Row {i} failed raw Ed25519 signature."}

        return {
            "ok": True,
            "verdict": "ACCEPTED_AS_VALID",
            "reason": "Naive DB check passed: all remaining rows are valid JSON with matching raw Ed25519 signatures (blind to deletion, backdating, reordering, key revocation, and split-view forks).",
        }

    @staticmethod
    def check_single_checkpoint(cp: Checkpoint, resolver: Any) -> Dict[str, Any]:
        ok = verify_checkpoint(cp, resolver)
        return {
            "ok": ok,
            "verdict": "ACCEPTED_AS_VALID" if ok else "BAD_SIG",
            "reason": (
                "Naive portal checked only the single checkpoint signature and accepted it as valid — completely blind to a second conflicting signed checkpoint."
                if ok
                else "Checkpoint signature invalid."
            ),
        }


def _local_key_seed(db_path: Path) -> str:
    """Random seed kept beside the database so local records still verify after a restart."""
    seed_file = db_path.with_name(db_path.name + ".keyseed")
    if not seed_file.exists():
        seed_file.write_text(secrets.token_hex(32))
    return seed_file.read_text().strip()


class SakshiEngine:
    """Thread-safe coordinator for Sakshi dual-state transparency logs."""

    def __init__(self, db_path: Optional[Path | str] = None, auto_seed: bool = True) -> None:
        self._lock = threading.RLock()
        self.db = SakshiDB(db_path=db_path)
        self._key_seed = os.getenv("SAKSHI_KEY_SEED") or _local_key_seed(Path(self.db.db_path))
        self.key_registry = KeyRegistry()
        self.logs: Dict[str, MerkleLog] = {
            MH_ORIGIN: MerkleLog(),
            KA_ORIGIN: MerkleLog(),
        }
        self.smts: Dict[str, SparseMerkleTree] = {
            MH_ORIGIN: SparseMerkleTree(),
            KA_ORIGIN: SparseMerkleTree(),
        }
        self.monitors: Dict[str, Monitor] = {}
        self.naive = NaiveChecker()
        self._last_ts: int = 0
        self._last_tamper_trace: Dict[str, Optional[Dict[str, Any]]] = {
            MH_ORIGIN: None,
            KA_ORIGIN: None,
        }
        self._fork_checkpoints: List[Dict[str, Any]] = []

        self._load_or_init_keys()
        self._init_monitors()

        mh_rows = self.db.get_log_entries(MH_ORIGIN)
        ka_rows = self.db.get_log_entries(KA_ORIGIN)
        if not mh_rows and not ka_rows:
            if auto_seed:
                seed_initial_data(self)
        else:
            self._rebuild_in_memory_from_db()

    # ------------------------------------------------- secret wrapping utils
    def _wrap_key(self, purpose: str) -> bytes:
        return hashlib.sha256(f"{self._key_seed}:{purpose}".encode("utf-8")).digest()

    def _encrypt_secret_bytes(self, plaintext: bytes, purpose: str) -> str:
        key = self._wrap_key(purpose)
        nonce = os.urandom(12)
        ct = AESGCM(key).encrypt(nonce, plaintext, None)
        return f"{nonce.hex()}:{ct.hex()}"

    def _decrypt_secret_bytes(self, blob: str, purpose: str) -> bytes:
        nonce_hex, _, ct_hex = blob.partition(":")
        if not nonce_hex or not ct_hex:
            raise ValueError(f"Malformed encrypted secret blob for {purpose}")
        key = self._wrap_key(purpose)
        return AESGCM(key).decrypt(bytes.fromhex(nonce_hex), bytes.fromhex(ct_hex), None)

    def _persist_key_record(self, entity: str, key_id: str) -> None:
        rec = self.key_registry.get_key_record(entity, key_id)
        if rec is None:
            return
        priv = self.key_registry.get_private_key(entity, key_id)
        enc_seed = self._encrypt_secret_bytes(priv_to_bytes(priv), "signing-keys-wrap-v1")
        self.db.upsert_signing_key(
            entity=rec.entity,
            key_id=rec.key_id,
            seed_material=enc_seed,
            public_key_hex=rec.public_key_hex,
            created_at=rec.created_at,
            revoked_at=rec.revoked_at,
            revocation_reason=rec.revocation_reason,
            is_active=rec.is_active,
        )

    def _load_or_init_keys(self) -> None:
        persisted = self.db.get_signing_keys()
        if not persisted:
            self._register_default_keys()
            return
        self.key_registry = KeyRegistry()
        for row in persisted:
            raw_priv = self._decrypt_secret_bytes(row["seed_material"], "signing-keys-wrap-v1")
            priv = priv_from_bytes(raw_priv)
            self.key_registry.restore_key(
                entity=row["entity"],
                key_id=row["key_id"],
                private_key=priv,
                created_at=int(row["created_at"]),
                revoked_at=int(row["revoked_at"]) if row["revoked_at"] is not None else None,
                revocation_reason=str(row["revocation_reason"] or ""),
                is_active=bool(row["is_active"]),
            )

    @staticmethod
    def _hash_holder_token(token: str) -> str:
        return hashlib.sha256(token.encode("utf-8")).hexdigest()

    def _derive_demo_holder_token(self, origin: str, dept: str, record_id: str) -> str:
        digest = hmac.new(
            self._key_seed.encode("utf-8"),
            f"demo-holder-v1:{origin}:{dept}:{record_id}".encode("utf-8"),
            hashlib.sha256,
        ).digest()[:16]
        return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")

    def _ensure_holder_token(
        self,
        origin: str,
        dept: str,
        record_id: str,
        is_demo_seeded: bool = False,
    ) -> str:
        existing = self.db.get_holder_token_row(origin, dept, record_id)
        if existing is not None and existing.get("token_enc"):
            try:
                return self._decrypt_secret_bytes(
                    existing["token_enc"], "holder-token-wrap-v1"
                ).decode("utf-8")
            except Exception:
                pass
        if is_demo_seeded:
            token = self._derive_demo_holder_token(origin, dept, record_id)
        else:
            token = secrets.token_urlsafe(16)
        token_hash = self._hash_holder_token(token)
        token_enc = self._encrypt_secret_bytes(token.encode("utf-8"), "holder-token-wrap-v1")
        self.db.upsert_holder_token(
            origin=origin,
            dept=dept,
            record_id=record_id,
            token_hash=token_hash,
            token_enc=token_enc,
            is_demo_seeded=is_demo_seeded,
        )
        return token

    def _is_holder_token_valid(
        self,
        origin: str,
        dept: str,
        record_id: str,
        holder_token: Optional[str],
    ) -> bool:
        if not holder_token or not holder_token.strip():
            return False
        row = self.db.get_holder_token_row(origin, dept, record_id)
        if row is None or not row.get("token_hash"):
            return False
        candidate_hash = self._hash_holder_token(holder_token.strip())
        return hmac.compare_digest(candidate_hash, str(row["token_hash"]))

    def _is_record_demo_seeded(self, origin: str, dept: str, record_id: str) -> bool:
        row = self.db.get_holder_token_row(origin, dept, record_id)
        return bool(row and row.get("is_demo_seeded"))

    def get_demo_holder_token(
        self,
        record_id: str,
        dept: Optional[str] = None,
    ) -> Dict[str, Any]:
        with self._lock:
            origin, resolved_dept = self.resolve_record_location(record_id, dept)
            row = self.db.get_holder_token_row(origin, resolved_dept, record_id)
            if row is None or not row.get("is_demo_seeded"):
                raise KeyError(
                    f"Demo holder token is unavailable for non-seeded record '{record_id}'."
                )
            token = self._decrypt_secret_bytes(
                row["token_enc"], "holder-token-wrap-v1"
            ).decode("utf-8")
            return {
                "origin": origin,
                "dept": resolved_dept,
                "record_id": record_id,
                "holder_token": token,
                "is_demo_seeded": True,
            }

    # ------------------------------------------------------------- bootstrap
    def _next_ts(self, explicit_ts: Optional[int] = None) -> int:
        if explicit_ts is not None:
            if explicit_ts > self._last_ts:
                self._last_ts = explicit_ts
            return explicit_ts
        now = int(time.time())
        ts = now if now > self._last_ts else self._last_ts + 1
        self._last_ts = ts
        return ts

    def _register_default_keys(self) -> None:
        """Register deterministic demo Ed25519 keys for Log Operators and Departments and persist them."""
        self.key_registry = KeyRegistry()
        key_created_at = int(time.time()) - 86400 * 90  # 90 days ago

        # Separate Log Operator keys
        self.key_registry.generate_and_register(
            f"LOG:{MH_ORIGIN}",
            "mh-log-key-1",
            created_at=key_created_at,
            seed=f"{self._key_seed}:log-mh-revenue-key-1",
        )
        self.key_registry.generate_and_register(
            f"LOG:{KA_ORIGIN}",
            "ka-log-key-1",
            created_at=key_created_at,
            seed=f"{self._key_seed}:log-ka-revenue-key-1",
        )

        # Department Issuer keys (strictly separate from Log Operator keys)
        for dept in MH_DEPARTMENTS:
            slug = dept.lower()
            self.key_registry.generate_and_register(
                dept,
                f"mh-{slug}-key-1",
                created_at=key_created_at,
                seed=f"{self._key_seed}:issuer-{slug}-key-1",
            )
        for dept in KA_DEPARTMENTS:
            slug = dept.lower()
            self.key_registry.generate_and_register(
                dept,
                f"ka-{slug}-key-1",
                created_at=key_created_at,
                seed=f"{self._key_seed}:issuer-{slug}-key-1",
            )

        for k in self.key_registry.list_public_keys():
            self._persist_key_record(k["entity"], k["key_id"])

    def _init_monitors(self) -> None:
        self.monitors = {
            MH_ORIGIN: Monitor(
                origin=MH_ORIGIN,
                log_key_resolver=self.key_registry.log_key_resolver,
                key_registry=self.key_registry,
            ),
            KA_ORIGIN: Monitor(
                origin=KA_ORIGIN,
                log_key_resolver=self.key_registry.log_key_resolver,
                key_registry=self.key_registry,
            ),
        }

    def _rebuild_in_memory_from_db(self) -> None:
        """Rebuild MerkleLog, SMT, and Monitor mirrors from persisted SQLite state."""
        for origin in (MH_ORIGIN, KA_ORIGIN):
            rows = self.db.get_log_entries(origin)
            log = MerkleLog()
            smt = SparseMerkleTree()
            entry_bytes_list: List[bytes] = []

            for r in rows:
                raw = r["entry_json"].encode("utf-8")
                log.append(raw)
                entry_bytes_list.append(raw)
                if r["issued_at"] > self._last_ts:
                    self._last_ts = r["issued_at"]
                if r["status"] in RECORD_STATUSES:
                    k = smt_key(r["dept"], r["record_id"])
                    v = smt_value(r["version"], r["status"], r["leaf_hash_hex"])
                    smt.update(k, v)

            self.logs[origin] = log
            self.smts[origin] = smt

            cp_row = self.db.get_latest_checkpoint(origin)
            if cp_row is not None:
                if cp_row["ts"] > self._last_ts:
                    self._last_ts = cp_row["ts"]
                cp = self._row_to_checkpoint(cp_row)
                self.monitors[origin].audit(entry_bytes_list, cp)

    def _row_to_checkpoint(self, row: Dict[str, Any]) -> Checkpoint:
        return Checkpoint(
            origin=row["origin"],
            key_id=row["key_id"],
            size=int(row["size"]),
            root=bytes.fromhex(row["root_hex"]),
            ts=int(row["ts"]),
            sig=bytes.fromhex(row["sig_hex"]),
        )

    def _sign_and_persist_checkpoint(self, origin: str, ts: Optional[int] = None) -> Checkpoint:
        kid, priv = self.key_registry.get_active_signing_key(f"LOG:{origin}")
        cp_ts = self._next_ts(ts)
        cp = sign_checkpoint(origin, kid, self.logs[origin], priv, ts=cp_ts)
        self.db.insert_checkpoint(
            origin=cp.origin,
            key_id=cp.key_id,
            size=cp.size,
            root_hex=cp.root.hex(),
            ts=cp.ts,
            sig_hex=cp.sig.hex(),
            compact_b64=cp.to_qr_string(),
        )
        return cp

    def _get_latest_cp(self, origin: str) -> Checkpoint:
        row = self.db.get_latest_checkpoint(origin)
        if row is None:
            return self._sign_and_persist_checkpoint(origin)
        return self._row_to_checkpoint(row)

    def _entries_bytes(self, origin: str) -> List[bytes]:
        return [r["entry_json"].encode("utf-8") for r in self.db.get_log_entries(origin)]

    def _get_record_versions(self, origin: str, dept: str, record_id: str) -> List[Dict[str, Any]]:
        rows = self.db.get_log_entries(origin)
        return [r for r in rows if r["dept"] == dept and r["record_id"] == record_id]

    def resolve_record_location(self, record_id: str, dept: Optional[str] = None) -> Tuple[str, str]:
        """Find (origin, dept) for a record_id across MH and KA logs."""
        if dept:
            origin = _dept_to_origin(dept)
            if self._get_record_versions(origin, dept, record_id):
                return origin, dept
            raise KeyError(f"Record '{record_id}' not found in department '{dept}'")

        for origin in (MH_ORIGIN, KA_ORIGIN):
            for r in self.db.get_log_entries(origin):
                if r["record_id"] == record_id and r["status"] in RECORD_STATUSES:
                    return origin, r["dept"]
        raise KeyError(f"Record '{record_id}' not found")

    def _audit_origin_internal(self, origin: str) -> Dict[str, Any]:
        entries = self._entries_bytes(origin)
        cp = self._get_latest_cp(origin)
        ok, report = self.monitors[origin].audit(entries, cp)
        if not ok:
            self._last_tamper_trace[origin] = self._build_tamper_trace(origin, report)
        return {
            "origin": origin,
            "ok": ok,
            "report": report,
            "tamper_trace": None if ok else self._last_tamper_trace[origin],
        }

    def _build_tamper_trace(self, origin: str, report: Dict[str, Any]) -> Dict[str, Any]:
        """Build a visual Merkle trace highlighting where tampering broke verification."""
        rows = self.db.get_log_entries(origin)
        tampered_idx = report.get("index", 0)
        if not rows:
            return {"tampered_index": tampered_idx, "steps": [], "tree_size": 0}
        safe_idx = max(0, min(tampered_idx, len(rows) - 1))
        tmp = MerkleLog()
        for r in rows:
            tmp.append(r["entry_json"].encode("utf-8"))
        trace = tmp.trace_inclusion_path(safe_idx, len(tmp))
        trace["tampered_index"] = safe_idx
        trace["alert"] = report.get("alert")
        trace["expected_root_hex"] = (
            self.monitors[origin].accepted.root.hex()
            if self.monitors[origin].accepted is not None
            else None
        )
        trace["db_root_hex"] = tmp.root().hex()
        trace["root_mismatch"] = trace["expected_root_hex"] != trace["db_root_hex"]
        return trace

    def _vault_plaintext(self, dept: str, record_id: str, version: int) -> Tuple[Optional[Dict[str, Any]], bool]:
        vrow = self.db.get_vault_entry(dept, record_id, version)
        if vrow is None:
            return None, False
        if vrow["is_shredded"] or vrow["dek_hex"] is None:
            return None, True
        dek = bytes.fromhex(vrow["dek_hex"])
        nonce = bytes.fromhex(vrow["nonce_hex"])
        ct = bytes.fromhex(vrow["ciphertext_hex"])
        return decrypt_vault_payload(dek, nonce, ct), False

    def _build_geo_evidence_response(
        self,
        origin: str,
        dept: str,
        record_id: str,
        version: int,
        vault_data: Optional[Dict[str, Any]],
        is_shredded: bool,
        pii_allowed: bool = True,
    ) -> Optional[Dict[str, Any]]:
        meta_raw = self.db.get_geo_meta(origin, dept, record_id, version)
        if not meta_raw:
            return None
        meta = json.loads(meta_raw)
        if is_shredded or vault_data is None:
            return {
                **meta,
                "image_data_url": None,
                "shredded": True,
                "locked": False,
            }
        if not pii_allowed:
            return {
                **meta,
                "image_data_url": None,
                "shredded": False,
                "locked": True,
            }
        image_data_url = vault_data.get("geo_photo_data_url")
        return {
            **meta,
            "image_data_url": image_data_url if isinstance(image_data_url, str) else None,
            "shredded": not isinstance(image_data_url, str),
            "locked": False,
        }

    # --------------------------------------------------------------- health
    def health(self) -> Dict[str, Any]:
        with self._lock:
            mh_cp = self._get_latest_cp(MH_ORIGIN)
            ka_cp = self._get_latest_cp(KA_ORIGIN)
            mh_mon = self.monitors[MH_ORIGIN]
            ka_mon = self.monitors[KA_ORIGIN]
            return {
                "status": "ok",
                "primary_origin": MH_ORIGIN,
                "peer_origin": KA_ORIGIN,
                "log_size": len(self.logs[MH_ORIGIN]),
                "db_size": len(self.db.get_log_entries(MH_ORIGIN)),
                "mh_root_hex": mh_cp.root.hex(),
                "smt_root_hex": self.smts[MH_ORIGIN].root().hex(),
                "ka_log_size": len(self.logs[KA_ORIGIN]),
                "ka_root_hex": ka_cp.root.hex(),
                "monitor_status": "ALERT" if mh_mon.alerts else "HEALTHY",
                "monitor_alerts": len(mh_mon.alerts),
                "peer_monitor_alerts": len(ka_mon.alerts),
                "active_keys": [k for k in self.key_registry.list_public_keys() if k["is_active"]],
                "federation_anchors": len(self.db.get_federation_anchors()),
            }

    # ----------------------------------------------------------------- keys
    def list_keys(self, entity: Optional[str] = None) -> List[Dict[str, Any]]:
        """Expose PUBLIC key metadata ONLY — never private keys."""
        with self._lock:
            return self.key_registry.list_public_keys(entity=entity)

    def rotate_key(
        self,
        dept: str,
        new_key_id: str,
        revoke_old: bool = False,
        reason: str = "Scheduled key rotation",
    ) -> Dict[str, Any]:
        with self._lock:
            old_kid: Optional[str] = None
            try:
                old_kid, _ = self.key_registry.get_active_signing_key(dept)
            except KeyError:
                old_kid = None
            rotated_at = self._next_ts()
            rec = self.key_registry.rotate_key(
                entity=dept,
                new_key_id=new_key_id,
                rotated_at=rotated_at,
                revoke_old=revoke_old,
                reason=reason,
            )
            if old_kid is not None:
                self._persist_key_record(dept, old_kid)
            self._persist_key_record(dept, rec.key_id)
            return {
                "status": "rotated",
                "entity": dept,
                "new_key": rec.to_public_dict(),
                "revoke_old": revoke_old,
                "reason": reason,
                "keys": self.key_registry.list_public_keys(entity=dept),
            }

    def revoke_key(self, dept: str, key_id: str, reason: str = "Key compromised") -> Dict[str, Any]:
        with self._lock:
            revoked_at = self._next_ts()
            rec = self.key_registry.revoke_key(
                entity=dept,
                key_id=key_id,
                revoked_at=revoked_at,
                reason=reason,
            )
            self._persist_key_record(dept, rec.key_id)
            return {
                "status": "revoked",
                "entity": dept,
                "revoked_key": rec.to_public_dict(),
                "note": "Historical entries signed before revocation remain valid; new entries signed with this key at/after revocation will fail verification.",
                "keys": self.key_registry.list_public_keys(entity=dept),
            }

    # -------------------------------------------------------------- records
    def list_records(self, dept: Optional[str] = None) -> List[Dict[str, Any]]:
        with self._lock:
            grouped: Dict[Tuple[str, str, str], List[Dict[str, Any]]] = {}
            origins = (_dept_to_origin(dept),) if dept else (MH_ORIGIN, KA_ORIGIN)
            for origin in origins:
                for r in self.db.get_log_entries(origin):
                    if r["status"] not in RECORD_STATUSES:
                        continue
                    if dept and r["dept"] != dept:
                        continue
                    grouped.setdefault((origin, r["dept"], r["record_id"]), []).append(r)

            records_out: List[Dict[str, Any]] = []
            for (origin, d, rid), versions in grouped.items():
                versions_sorted = sorted(versions, key=lambda x: x["version"])
                latest = versions_sorted[-1]
                entry_obj = json.loads(latest["entry_json"])
                _, is_shredded = self._vault_plaintext(d, rid, latest["version"])
                meta_raw = self.db.get_issuer_meta(origin, d, rid, latest["version"])
                issuer_authority = json.loads(meta_raw) if meta_raw else None
                has_geo_evidence = self.db.get_geo_meta(origin, d, rid, latest["version"]) is not None
                records_out.append({
                    "origin": origin,
                    "dept": d,
                    "record_id": rid,
                    "latest_version": latest["version"],
                    "status": latest["status"],
                    "leaf_index": latest["leaf_index"],
                    "leaf_hash_hex": latest["leaf_hash_hex"],
                    "record_commit": entry_obj.get("commit", ""),
                    "issuer_kid": entry_obj.get("kid", ""),
                    "issued_at": latest["issued_at"],
                    "is_shredded": is_shredded,
                    "has_geo_evidence": has_geo_evidence,
                    "is_demo_seeded": self._is_record_demo_seeded(origin, d, rid),
                    "issuer_authority": issuer_authority,
                    "history": [
                        {
                            "version": v["version"],
                            "status": v["status"],
                            "leaf_index": v["leaf_index"],
                            "leaf_hash_hex": v["leaf_hash_hex"],
                            "issued_at": v["issued_at"],
                        }
                        for v in versions_sorted
                    ],
                })

            return sorted(records_out, key=lambda x: (x["origin"] != MH_ORIGIN, x["dept"], x["record_id"]))

    def issue_record(
        self,
        dept: str,
        record_id: str,
        fields: Dict[str, str],
        issued_at: Optional[int] = None,
        issuer_authority: Optional[Dict[str, Any]] = None,
        geo_evidence: Optional[Dict[str, Any]] = None,
        is_demo_seeded: bool = False,
    ) -> Dict[str, Any]:
        with self._lock:
            origin = _dept_to_origin(dept)
            if self._get_record_versions(origin, dept, record_id):
                raise ValueError(f"Record '{record_id}' already exists in '{dept}'. Use correct/revoke instead.")
            return self._append_record_version(
                origin=origin,
                dept=dept,
                record_id=record_id,
                version=1,
                status="ISSUED",
                prev_leaf_hex="",
                fields=fields,
                issued_at=issued_at,
                issuer_authority=issuer_authority,
                geo_evidence=geo_evidence,
                is_demo_seeded=is_demo_seeded,
            )

    def correct_record(
        self,
        record_id: str,
        fields: Dict[str, str],
        dept: Optional[str] = None,
        issued_at: Optional[int] = None,
        issuer_authority: Optional[Dict[str, Any]] = None,
        geo_evidence: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        with self._lock:
            origin, resolved_dept = self.resolve_record_location(record_id, dept)
            versions = self._get_record_versions(origin, resolved_dept, record_id)
            latest = sorted(versions, key=lambda x: x["version"])[-1]
            if latest["status"] == "REVOKED":
                raise ValueError(f"Cannot correct revoked record '{record_id}'")
            return self._append_record_version(
                origin=origin,
                dept=resolved_dept,
                record_id=record_id,
                version=latest["version"] + 1,
                status="CORRECTED",
                prev_leaf_hex=latest["leaf_hash_hex"],
                fields=fields,
                issued_at=issued_at,
                issuer_authority=issuer_authority,
                geo_evidence=geo_evidence,
            )

    def revoke_record(
        self,
        record_id: str,
        reason: str = "Revoked by issuing authority",
        dept: Optional[str] = None,
        issued_at: Optional[int] = None,
        issuer_authority: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        with self._lock:
            origin, resolved_dept = self.resolve_record_location(record_id, dept)
            versions = self._get_record_versions(origin, resolved_dept, record_id)
            latest = sorted(versions, key=lambda x: x["version"])[-1]
            if latest["status"] == "REVOKED":
                raise ValueError(f"Record '{record_id}' is already revoked")
            return self._append_record_version(
                origin=origin,
                dept=resolved_dept,
                record_id=record_id,
                version=latest["version"] + 1,
                status="REVOKED",
                prev_leaf_hex=latest["leaf_hash_hex"],
                fields={"revocation_reason": reason, "revoked_record_id": record_id},
                issued_at=issued_at,
                issuer_authority=issuer_authority,
            )

    def _append_record_version(
        self,
        origin: str,
        dept: str,
        record_id: str,
        version: int,
        status: str,
        prev_leaf_hex: str,
        fields: Dict[str, str],
        issued_at: Optional[int] = None,
        issuer_authority: Optional[Dict[str, Any]] = None,
        geo_evidence: Optional[Dict[str, Any]] = None,
        is_demo_seeded: bool = False,
    ) -> Dict[str, Any]:
        str_fields = {str(k): str(v) for k, v in fields.items()}
        if not str_fields:
            raise ValueError("fields must be a non-empty dictionary")

        geo_meta: Optional[Dict[str, Any]] = None
        geo_photo_data_url: Optional[str] = None
        if geo_evidence is not None:
            geo_meta, geo_photo_data_url = validate_and_normalize_geo_evidence(geo_evidence)
            # Commit ONLY the SHA-256 hash and geo metadata (zero raw image bytes in public log)
            str_fields["evidence_photo_sha256"] = geo_meta["sha256_hex"]
            str_fields["evidence_geo"] = _format_evidence_geo(geo_meta)

        ts = self._next_ts(issued_at)
        salts = generate_field_salts(str_fields)
        record_commit, _ = compute_record_commit(str_fields, salts)
        issuer_kid, issuer_priv = self.key_registry.get_active_signing_key(dept)

        entry_bytes = sign_and_make_entry(
            dept=dept,
            record_id=record_id,
            version=version,
            status=status,
            record_commit=record_commit,
            prev_leaf_hex=prev_leaf_hex,
            issued_at=ts,
            issuer_kid=issuer_kid,
            issuer_priv_key=issuer_priv,
        )
        entry_json = entry_bytes.decode("utf-8")
        lh_hex = leaf_hash(entry_bytes).hex()

        # Append to Merkle log
        leaf_idx = self.logs[origin].append(entry_bytes)

        # Encrypt PII + salts (+ optional geo photo bytes) into isolated dept_vault
        vault_payload: Dict[str, Any] = {"fields": str_fields, "salts": salts}
        if geo_photo_data_url is not None:
            vault_payload["geo_photo_data_url"] = geo_photo_data_url
        dek, nonce, ct = encrypt_vault_payload(vault_payload)
        self.db.upsert_vault_entry(
            dept=dept,
            record_id=record_id,
            version=version,
            nonce_hex=nonce.hex(),
            ciphertext_hex=ct.hex(),
            dek_hex=dek.hex(),
            is_shredded=0,
        )

        # Persist non-PII issuing officer & office accountability metadata (survives DPDP shredding)
        stored_authority: Optional[Dict[str, Any]] = None
        if issuer_authority is not None:
            stored_authority = {**issuer_authority, "key_id": issuer_kid}
            self.db.upsert_issuer_meta(
                origin=origin,
                dept=dept,
                record_id=record_id,
                version=version,
                authority_json=json.dumps(stored_authority, ensure_ascii=False),
            )

        # Persist non-PII geo-evidence metadata (image stays strictly inside encrypted vault)
        geo_evidence_out: Optional[Dict[str, Any]] = None
        if geo_meta is not None:
            self.db.upsert_geo_meta(
                origin=origin,
                dept=dept,
                record_id=record_id,
                version=version,
                meta_json=json.dumps(geo_meta, ensure_ascii=False),
            )
            geo_evidence_out = {
                **geo_meta,
                "image_data_url": geo_photo_data_url,
                "shredded": False,
            }

        # Store Zero-PII entry in public_log_entries
        self.db.insert_log_entry(
            origin=origin,
            leaf_index=leaf_idx,
            entry_json=entry_json,
            leaf_hash_hex=lh_hex,
            dept=dept,
            record_id=record_id,
            version=version,
            status=status,
            issued_at=ts,
        )

        # Update 256-bit Sparse Merkle Tree for latest-version / non-revocation proof
        k = smt_key(dept, record_id)
        v = smt_value(version, status, lh_hex)
        self.smts[origin].update(k, v)

        # Sign & store new Checkpoint
        cp = self._sign_and_persist_checkpoint(origin, ts=ts)

        # Ensure a per-record holder capability token exists (returned ONLY to issuing officer)
        holder_token: Optional[str] = None
        if status in ("ISSUED", "CORRECTED"):
            holder_token = self._ensure_holder_token(
                origin=origin,
                dept=dept,
                record_id=record_id,
                is_demo_seeded=is_demo_seeded,
            )

        # Independent Monitor audit
        audit_result = self._audit_origin_internal(origin)

        return {
            "origin": origin,
            "dept": dept,
            "record_id": record_id,
            "version": version,
            "status": status,
            "leaf_index": leaf_idx,
            "leaf_hash_hex": lh_hex,
            "record_commit": record_commit,
            "issuer_kid": issuer_kid,
            "issued_at": ts,
            "issuer_authority": stored_authority,
            "geo_evidence": geo_evidence_out,
            "holder_token": holder_token,
            "entry": json.loads(entry_json),
            "checkpoint": cp.to_dict(),
            "smt_root_hex": self.smts[origin].root().hex(),
            "monitor": audit_result,
        }

    # --------------------------------------------------------------- proofs
    def get_record_proof(
        self,
        record_id: str,
        dept: Optional[str] = None,
        version: Optional[int] = None,
        holder_token: Optional[str] = None,
        pii_authorized: bool = False,
    ) -> Dict[str, Any]:
        with self._lock:
            origin, resolved_dept = self.resolve_record_location(record_id, dept)
            versions = sorted(self._get_record_versions(origin, resolved_dept, record_id), key=lambda x: x["version"])
            if version is None:
                target = versions[-1]
            else:
                matches = [v for v in versions if v["version"] == version]
                if not matches:
                    raise KeyError(f"Version {version} not found for '{record_id}'")
                target = matches[0]

            latest = versions[-1]
            cp = self._get_latest_cp(origin)
            log = self.logs[origin]
            leaf_idx = target["leaf_index"]
            entry_obj = json.loads(target["entry_json"])

            inclusion_proof = [p.hex() for p in log.inclusion_proof(leaf_idx, cp.size)] if leaf_idx < cp.size else []
            trace = log.trace_inclusion_path(leaf_idx, cp.size) if leaf_idx < cp.size else None

            # SMT proof for latest version & non-revocation
            k = smt_key(resolved_dept, record_id)
            expected_val = smt_value(target["version"], target["status"], target["leaf_hash_hex"])
            smt_proof = self.smts[origin].get_proof(k)
            is_latest_by_smt = verify_smt_proof(self.smts[origin].root(), k, expected_val, smt_proof)

            # Issuer public key metadata (for pure-browser offline verification)
            issuer_rec = self.key_registry.get_key_record(resolved_dept, entry_obj["kid"])
            log_rec = self.key_registry.get_key_record(f"LOG:{origin}", cp.key_id)

            vault_data, is_shredded = self._vault_plaintext(resolved_dept, record_id, target["version"])
            token_ok = self._is_holder_token_valid(origin, resolved_dept, record_id, holder_token)
            pii_allowed = bool(pii_authorized or token_ok)
            is_demo_seeded = self._is_record_demo_seeded(origin, resolved_dept, record_id)

            field_hashes: Dict[str, str] = {}
            if vault_data and isinstance(vault_data.get("fields"), dict) and isinstance(vault_data.get("salts"), dict):
                try:
                    _, field_hashes = compute_record_commit(vault_data["fields"], vault_data["salts"])
                except Exception:
                    field_hashes = {}

            show_plaintext = bool(pii_allowed and not is_shredded and vault_data is not None)
            meta_raw = self.db.get_issuer_meta(origin, resolved_dept, record_id, target["version"])
            issuer_authority = json.loads(meta_raw) if meta_raw else None
            geo_evidence = self._build_geo_evidence_response(
                origin,
                resolved_dept,
                record_id,
                target["version"],
                vault_data,
                is_shredded,
                pii_allowed=pii_allowed,
            )

            return {
                "origin": origin,
                "dept": resolved_dept,
                "record_id": record_id,
                "version": target["version"],
                "latest_version": latest["version"],
                "is_latest": target["version"] == latest["version"],
                "status": target["status"],
                "latest_status": latest["status"],
                "is_revoked": latest["status"] == "REVOKED",
                "leaf_index": leaf_idx,
                "leaf_hash_hex": target["leaf_hash_hex"],
                "entry_json": target["entry_json"],
                "entry": entry_obj,
                "merkle_proof": inclusion_proof,
                "trace_inclusion_path": trace,
                "checkpoint": cp.to_dict(),
                "smt": {
                    "proof": smt_proof,
                    "is_latest_version": is_latest_by_smt,
                    "is_not_revoked": target["status"] != "REVOKED",
                    "smt_root_hex": self.smts[origin].root().hex(),
                },
                "keys": {
                    "issuer_public_key": issuer_rec.to_public_dict() if issuer_rec else None,
                    "log_public_key": log_rec.to_public_dict() if log_rec else None,
                },
                "is_shredded": is_shredded,
                "pii_unlocked": pii_allowed,
                "is_demo_seeded": is_demo_seeded,
                "field_hashes": field_hashes,
                "fields": vault_data["fields"] if show_plaintext and vault_data else None,
                "available_fields": sorted(vault_data["fields"].keys()) if show_plaintext and vault_data else [],
                "issuer_authority": issuer_authority,
                "geo_evidence": geo_evidence,
                "history": [
                    {
                        "version": v["version"],
                        "status": v["status"],
                        "leaf_index": v["leaf_index"],
                        "leaf_hash_hex": v["leaf_hash_hex"],
                        "issued_at": v["issued_at"],
                    }
                    for v in versions
                ],
            }

    # ------------------------------------------------- selective disclosure
    def create_disclosure(
        self,
        record_id: str,
        reveal_keys: List[str],
        dept: Optional[str] = None,
        version: Optional[int] = None,
        holder_token: Optional[str] = None,
        pii_authorized: bool = False,
    ) -> Dict[str, Any]:
        with self._lock:
            origin, resolved_dept = self.resolve_record_location(record_id, dept)
            if not (pii_authorized or self._is_holder_token_valid(origin, resolved_dept, record_id, holder_token)):
                raise PermissionError(
                    "Citizen QR holder token or issuing officer authorization is required to generate a selective disclosure bundle."
                )
            versions = sorted(self._get_record_versions(origin, resolved_dept, record_id), key=lambda x: x["version"])
            target = versions[-1] if version is None else next((v for v in versions if v["version"] == version), None)
            if target is None:
                raise KeyError(f"Version {version} not found for '{record_id}'")

            vault_data, is_shredded = self._vault_plaintext(resolved_dept, record_id, target["version"])
            if is_shredded or vault_data is None:
                raise ValueError(f"Record '{record_id}' v{target['version']} has been crypto-shredded; fields cannot be disclosed.")

            entry_obj = json.loads(target["entry_json"])
            bundle = create_disclosure_bundle(vault_data["fields"], vault_data["salts"], reveal_keys)
            return {
                "origin": origin,
                "dept": resolved_dept,
                "record_id": record_id,
                "version": target["version"],
                "record_commit": entry_obj["commit"],
                "bundle": bundle,
                "revealed_count": len(bundle["revealed"]),
                "hidden_count": len(bundle["hidden_commits"]),
            }

    def verify_disclosure(self, bundle: Dict[str, Any], expected_record_commit: str) -> Dict[str, Any]:
        ok, detail = verify_disclosure_bundle(bundle, expected_record_commit)
        return {"valid": ok, "detail": detail, "expected_record_commit": expected_record_commit}

    # ------------------------------------------------------ crypto-shredding
    def shred_record(
        self,
        record_id: str,
        dept: Optional[str] = None,
        version: Optional[int] = None,
    ) -> Dict[str, Any]:
        with self._lock:
            origin, resolved_dept = self.resolve_record_location(record_id, dept)
            if version is not None:
                count = 1 if self.db.shred_vault_entry(resolved_dept, record_id, version) else 0
                target_v = version
            else:
                count = self.db.shred_all_versions(resolved_dept, record_id)
                versions = sorted(self._get_record_versions(origin, resolved_dept, record_id), key=lambda x: x["version"])
                target_v = versions[-1]["version"]

            if count == 0:
                raise KeyError(f"No vault entries found to shred for '{record_id}'")

            proof = self.get_record_proof(record_id, dept=resolved_dept, version=target_v)
            leaf_ok = verify_inclusion(
                bytes.fromhex(proof["leaf_hash_hex"]),
                proof["leaf_index"],
                proof["checkpoint"]["size"],
                [bytes.fromhex(h) for h in proof["merkle_proof"]],
                bytes.fromhex(proof["checkpoint"]["root_hex"]),
            )
            return {
                "status": "shredded",
                "origin": origin,
                "dept": resolved_dept,
                "record_id": record_id,
                "shredded_versions": count,
                "is_shredded": True,
                "pii_readable": False,
                "merkle_proof_still_valid": leaf_ok,
                "leaf_hash_hex": proof["leaf_hash_hex"],
                "root_hex": proof["checkpoint"]["root_hex"],
                "note": "Per-record AES-256-GCM key destroyed (DPDP erasure). Public Merkle log proof remains cryptographically intact with zero PII exposed.",
            }

    # -------------------------------------------------------- online verify
    def verify_online(
        self,
        record_id: str,
        dept: Optional[str] = None,
        version: Optional[int] = None,
        entry_json: Optional[str] = None,
        leaf_index: Optional[int] = None,
        holder_token: Optional[str] = None,
        pii_authorized: bool = False,
    ) -> Dict[str, Any]:
        with self._lock:
            origin, resolved_dept = self.resolve_record_location(record_id, dept)
            versions = sorted(self._get_record_versions(origin, resolved_dept, record_id), key=lambda x: x["version"])
            target = versions[-1] if version is None else next((v for v in versions if v["version"] == version), None)
            if target is None:
                raise KeyError(f"Version {version} not found for '{record_id}'")

            raw_json = entry_json if entry_json is not None else target["entry_json"]
            raw_bytes = raw_json.encode("utf-8")
            e = json.loads(raw_json)
            idx = target["leaf_index"] if leaf_index is None else leaf_index
            cp = self._get_latest_cp(origin)
            log = self.logs[origin]

            cp_ok = verify_checkpoint(cp, self.key_registry.log_key_resolver)
            lh = leaf_hash(raw_bytes)
            if 0 <= idx < cp.size <= len(log):
                proof = log.inclusion_proof(idx, cp.size)
                inclusion_ok = verify_inclusion(lh, idx, cp.size, proof, cp.root)
            else:
                inclusion_ok = False

            payload = signing_payload_for_entry(
                e["dept"], e["rid"], e["v"], e["status"], e["commit"], e["prev"], e["at"], e["kid"]
            )
            issuer_ok, issuer_reason = self.key_registry.verify_issuer_signature(
                e["dept"], e["kid"], payload, e["isig"], e["at"]
            )

            k = smt_key(resolved_dept, record_id)
            expected_val = smt_value(e["v"], e["status"], lh.hex())
            smt_proof = self.smts[origin].get_proof(k)
            is_latest = verify_smt_proof(self.smts[origin].root(), k, expected_val, smt_proof)
            is_not_revoked = e["status"] != "REVOKED"

            all_ok = cp_ok and inclusion_ok and issuer_ok and is_latest and is_not_revoked
            meta_raw = self.db.get_issuer_meta(origin, resolved_dept, record_id, target["version"])
            issuer_authority = json.loads(meta_raw) if meta_raw else None
            vault_data, is_shredded = self._vault_plaintext(resolved_dept, record_id, target["version"])
            token_ok = self._is_holder_token_valid(origin, resolved_dept, record_id, holder_token)
            pii_allowed = bool(pii_authorized or token_ok)
            is_demo_seeded = self._is_record_demo_seeded(origin, resolved_dept, record_id)

            field_hashes: Dict[str, str] = {}
            if vault_data and isinstance(vault_data.get("fields"), dict) and isinstance(vault_data.get("salts"), dict):
                try:
                    _, field_hashes = compute_record_commit(vault_data["fields"], vault_data["salts"])
                except Exception:
                    field_hashes = {}

            show_plaintext = bool(pii_allowed and not is_shredded and vault_data is not None)
            geo_evidence = self._build_geo_evidence_response(
                origin,
                resolved_dept,
                record_id,
                target["version"],
                vault_data,
                is_shredded,
                pii_allowed=pii_allowed,
            )
            return {
                "valid": all_ok,
                "origin": origin,
                "dept": resolved_dept,
                "record_id": record_id,
                "version": e["v"],
                "issuer_kid": e["kid"],
                "issuer_authority": issuer_authority,
                "geo_evidence": geo_evidence,
                "is_shredded": is_shredded,
                "pii_unlocked": pii_allowed,
                "is_demo_seeded": is_demo_seeded,
                "field_hashes": field_hashes,
                "fields": vault_data["fields"] if show_plaintext and vault_data else None,
                "checks": {
                    "checkpoint_signature": cp_ok,
                    "merkle_inclusion": inclusion_ok,
                    "issuer_signature": issuer_ok,
                    "issuer_key_detail": issuer_reason,
                    "smt_is_latest_version": is_latest,
                    "not_revoked": is_not_revoked,
                },
                "checkpoint": cp.to_dict(),
            }

    # -------------------------------------------------------------- monitor
    def get_monitor_status(self, origin: Optional[str] = None) -> Dict[str, Any]:
        with self._lock:
            target = origin or MH_ORIGIN
            mon = self.monitors[target]
            accepted = mon.accepted.to_dict() if mon.accepted else None
            return {
                "origin": target,
                "status": "ALERT" if mon.alerts else "HEALTHY",
                "mirror_size": len(mon.mirror),
                "db_size": len(self.db.get_log_entries(target)),
                "audit_count": mon.audit_count,
                "accepted_checkpoint": accepted,
                "alerts": mon.alerts[-20:],
                "total_alerts": len(mon.alerts),
                "tamper_trace": self._last_tamper_trace.get(target),
                "fork_checkpoints": list(self._fork_checkpoints),
            }

    def get_latest_checkpoint_bundle(self, origin: Optional[str] = None) -> Dict[str, Any]:
        """Return latest signed checkpoint and its public key hex (read-only)."""
        with self._lock:
            target = origin or MH_ORIGIN
            if target not in self.logs:
                raise KeyError(f"Unknown log origin '{target}'")
            cp = self._get_latest_cp(target)
            log_rec = self.key_registry.get_key_record(f"LOG:{target}", cp.key_id)
            return {
                "origin": target,
                "checkpoint": cp.to_dict(),
                "public_key_hex": log_rec.public_key_hex if log_rec else None,
                "log_size": len(self.logs[target]),
            }

    def get_consistency_proof(
        self,
        old_size: int,
        new_size: Optional[int] = None,
        origin: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Generate an RFC 6962 consistency proof between old_size and new_size (read-only)."""
        with self._lock:
            target = origin or MH_ORIGIN
            if target not in self.logs:
                raise KeyError(f"Unknown log origin '{target}'")
            log = self.logs[target]
            resolved_new = len(log) if new_size is None else new_size
            if old_size < 0 or resolved_new < 0 or old_size > resolved_new or resolved_new > len(log):
                raise ValueError(
                    f"Invalid consistency proof bounds: old_size={old_size}, new_size={resolved_new}, log_size={len(log)}"
                )
            proof_bytes = log.consistency_proof(old_size, resolved_new)
            old_root = log.root(old_size).hex()
            new_root = log.root(resolved_new).hex()
            cp = self._get_latest_cp(target)
            return {
                "origin": target,
                "old_size": old_size,
                "new_size": resolved_new,
                "old_root_hex": old_root,
                "new_root_hex": new_root,
                "consistency_proof": [p.hex() for p in proof_bytes],
                "checkpoint": cp.to_dict(),
            }

    def run_monitor_audit(self, origin: Optional[str] = None) -> Dict[str, Any]:
        with self._lock:
            target = origin or MH_ORIGIN
            res = self._audit_origin_internal(target)
            res["monitor_status"] = self.get_monitor_status(target)
            return res

    # --------------------------------------------------------------- gossip
    def gossip_compare(self, qr_a: str, qr_b: str, fetch_consistency: bool = True) -> Dict[str, Any]:
        with self._lock:
            cp_a = Checkpoint.from_qr_string(qr_a)
            cp_b = Checkpoint.from_qr_string(qr_b)
            consistency_hex: Optional[List[str]] = None
            consistency_bytes: Optional[List[bytes]] = None

            if (
                fetch_consistency
                and cp_a.origin == cp_b.origin
                and cp_a.size != cp_b.size
                and cp_a.origin in self.logs
            ):
                small, big = (cp_a, cp_b) if cp_a.size < cp_b.size else (cp_b, cp_a)
                log = self.logs[cp_a.origin]
                if big.size <= len(log):
                    consistency_bytes = log.consistency_proof(small.size, big.size)
                    consistency_hex = [p.hex() for p in consistency_bytes]

            status, detail = gossip_compare(
                cp_a, cp_b, self.key_registry.log_key_resolver, consistency=consistency_bytes
            )
            return {
                "status": status,
                "detail": detail,
                "checkpoint_a": cp_a.to_dict(),
                "checkpoint_b": cp_b.to_dict(),
                "consistency_proof": consistency_hex,
                "fork_detected": status == "FORK",
            }

    # ----------------------------------------------------------- federation
    def get_federation_status(self) -> Dict[str, Any]:
        with self._lock:
            mh_cp = self._get_latest_cp(MH_ORIGIN)
            ka_cp = self._get_latest_cp(KA_ORIGIN)
            anchors = self.db.get_federation_anchors()
            formatted = []
            for a in anchors:
                formatted.append({
                    "id": a["id"],
                    "source_origin": a["source_origin"],
                    "target_origin": a["target_origin"],
                    "anchor_index": a["anchor_index"],
                    "entry": json.loads(a["entry_json"]),
                    "source_cp": json.loads(a["source_cp_json"]),
                    "target_cp": json.loads(a["target_cp_json"]),
                    "anchored_at": a["anchored_at"],
                })
            return {
                "mh": {
                    "origin": MH_ORIGIN,
                    "size": len(self.logs[MH_ORIGIN]),
                    "checkpoint": mh_cp.to_dict(),
                    "smt_root_hex": self.smts[MH_ORIGIN].root().hex(),
                },
                "ka": {
                    "origin": KA_ORIGIN,
                    "size": len(self.logs[KA_ORIGIN]),
                    "checkpoint": ka_cp.to_dict(),
                    "smt_root_hex": self.smts[KA_ORIGIN].root().hex(),
                },
                "anchors": formatted,
                "anchor_count": len(formatted),
            }

    def anchor_federation(self, direction: str = "mh_to_ka") -> Dict[str, Any]:
        with self._lock:
            if direction == "mh_to_ka":
                src_origin, dst_origin = MH_ORIGIN, KA_ORIGIN
            elif direction == "ka_to_mh":
                src_origin, dst_origin = KA_ORIGIN, MH_ORIGIN
            else:
                raise ValueError("direction must be 'mh_to_ka' or 'ka_to_mh'")

            src_cp = self._get_latest_cp(src_origin)
            dst_kid, dst_priv = self.key_registry.get_active_signing_key(f"LOG:{dst_origin}")
            anchored_at = self._next_ts()

            temp_entries: List[bytes] = []
            info = anchor_checkpoint_into_peer_log(
                source_cp=src_cp,
                target_origin=dst_origin,
                target_log=self.logs[dst_origin],
                target_entries=temp_entries,
                anchored_at=anchored_at,
                target_operator_kid=dst_kid,
                target_operator_priv=dst_priv,
            )
            entry_bytes = info["entry_bytes"]
            entry_json = entry_bytes.decode("utf-8")
            anchor_idx = info["anchor_index"]

            self.db.insert_log_entry(
                origin=dst_origin,
                leaf_index=anchor_idx,
                entry_json=entry_json,
                leaf_hash_hex=info["anchor_leaf_hex"],
                dept=f"FED:{src_origin}",
                record_id=f"ANCHOR/{src_origin}/{src_cp.size}",
                version=1,
                status="FEDERATION_ANCHOR",
                issued_at=anchored_at,
            )
            dst_cp = self._sign_and_persist_checkpoint(dst_origin, ts=anchored_at)
            self._audit_origin_internal(dst_origin)

            proof_bytes = self.logs[dst_origin].inclusion_proof(anchor_idx, dst_cp.size)
            verified, verify_detail = verify_cross_anchor(
                source_cp=src_cp,
                anchor_entry_bytes=entry_bytes,
                anchor_index=anchor_idx,
                target_cp=dst_cp,
                target_inclusion_proof=proof_bytes,
                source_resolver=self.key_registry.log_key_resolver,
                target_resolver=self.key_registry.log_key_resolver,
            )

            self.db.insert_federation_anchor(
                source_origin=src_origin,
                target_origin=dst_origin,
                anchor_index=anchor_idx,
                entry_json=entry_json,
                source_cp_json=json.dumps(src_cp.to_dict()),
                target_cp_json=json.dumps(dst_cp.to_dict()),
                anchored_at=anchored_at,
            )

            return {
                "direction": direction,
                "source_origin": src_origin,
                "target_origin": dst_origin,
                "anchor_index": anchor_idx,
                "anchor_leaf_hex": info["anchor_leaf_hex"],
                "source_checkpoint": src_cp.to_dict(),
                "target_checkpoint": dst_cp.to_dict(),
                "inclusion_proof": [p.hex() for p in proof_bytes],
                "verified": verified,
                "detail": verify_detail,
            }

    # ------------------------------------------------------------ red-team
    def run_redteam_attack(
        self,
        attack_type: str,
        target_record_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        with self._lock:
            if attack_type not in VALID_ATTACK_TYPES:
                raise ValueError(f"Unknown attack_type '{attack_type}'. Valid: {VALID_ATTACK_TYPES}")

            origin = MH_ORIGIN
            rows = self.db.get_log_entries(origin)
            if not rows:
                raise ValueError("Log is empty; restore clean state first.")

            target_idx = self._pick_attack_target_index(rows, target_record_id)
            target_row = rows[target_idx]
            attack_description = ""

            if attack_type == "modify_content":
                e = json.loads(target_row["entry_json"])
                # Tamper with record commitment and re-sign with department key to fool naive checker
                e["commit"] = "ff" * 32
                issuer_priv = self.key_registry.get_private_key(e["dept"], e["kid"])
                payload = signing_payload_for_entry(
                    e["dept"], e["rid"], e["v"], e["status"], e["commit"], e["prev"], e["at"], e["kid"]
                )
                e["isig"] = issuer_priv.sign(payload).hex()
                new_json = json.dumps(e, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
                new_lh = leaf_hash(new_json.encode("utf-8")).hex()
                self.db.update_log_entry(origin, target_idx, new_json, new_lh)
                attack_description = f"Rogue insider silently replaced the commitment of '{e['rid']}' (entry #{target_idx}) and re-signed it with the department key."

            elif attack_type == "backdate_entry":
                e = json.loads(target_row["entry_json"])
                old_at = e["at"]
                e["at"] = max(1, old_at - 86400 * 365)
                issuer_priv = self.key_registry.get_private_key(e["dept"], e["kid"])
                payload = signing_payload_for_entry(
                    e["dept"], e["rid"], e["v"], e["status"], e["commit"], e["prev"], e["at"], e["kid"]
                )
                e["isig"] = issuer_priv.sign(payload).hex()
                new_json = json.dumps(e, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
                new_lh = leaf_hash(new_json.encode("utf-8")).hex()
                self.db.update_log_entry(origin, target_idx, new_json, new_lh, issued_at=e["at"])
                attack_description = f"Rogue insider backdated '{e['rid']}' (entry #{target_idx}) by 1 year ({old_at} -> {e['at']}) and re-signed it."

            elif attack_type == "delete_record":
                rid = target_row["record_id"]
                self.db.delete_log_entry_and_compact(origin, target_idx)
                attack_description = f"Rogue DBA silently deleted '{rid}' (entry #{target_idx}) from public_log_entries."

            elif attack_type == "reorder_records":
                if len(rows) < 2:
                    raise ValueError("Need at least 2 entries to reorder.")
                i = target_idx
                j = (target_idx + 1) % len(rows)
                swapped = [dict(r) for r in rows]
                swapped[i], swapped[j] = swapped[j], swapped[i]
                swapped[i]["leaf_index"] = i
                swapped[j]["leaf_index"] = j
                self.db.replace_origin_entries(origin, swapped)
                attack_description = f"Rogue insider swapped log positions #{i} and #{j} to rewrite chronological history."

            elif attack_type == "post_revocation_forgery":
                dept = "REV-LAND"
                old_kid, old_priv = self.key_registry.get_active_signing_key(dept)
                revoke_ts = self._next_ts()
                # Revoke the key, then forge a new entry dated AT/AFTER revocation with the revoked key
                self.key_registry.revoke_key(dept, old_kid, revoked_at=revoke_ts, reason="Simulated key theft")
                forge_ts = revoke_ts + 60
                fake_fields = {
                    "owner_name": "Forged Transfer (Red-Team)",
                    "survey_number": "999/Z",
                    "note": "Post-revocation forged 7/12 entry",
                }
                salts = generate_field_salts(fake_fields)
                commit, _ = compute_record_commit(fake_fields, salts)
                forged_bytes = sign_and_make_entry(
                    dept=dept,
                    record_id=f"7-12/FORGED/2026/{int(forge_ts) % 10000:04d}",
                    version=1,
                    status="ISSUED",
                    record_commit=commit,
                    prev_leaf_hex="",
                    issued_at=forge_ts,
                    issuer_kid=old_kid,
                    issuer_priv_key=old_priv,
                )
                forged_idx = len(rows)
                self.db.insert_log_entry(
                    origin=origin,
                    leaf_index=forged_idx,
                    entry_json=forged_bytes.decode("utf-8"),
                    leaf_hash_hex=leaf_hash(forged_bytes).hex(),
                    dept=dept,
                    record_id=f"7-12/FORGED/2026/{int(forge_ts) % 10000:04d}",
                    version=1,
                    status="ISSUED",
                    issued_at=forge_ts,
                )
                # Update checkpoint to simulate compromised log operator signing it
                self.logs[origin].append(forged_bytes)
                self._sign_and_persist_checkpoint(origin, ts=forge_ts)
                # Re-register a fresh active key so normal console stays usable if desired
                recovery_kid = f"mh-rev-land-recovery-{revoke_ts % 1000}"
                self.key_registry.generate_and_register(
                    dept, recovery_kid, created_at=revoke_ts + 1
                )
                self._persist_key_record(dept, old_kid)
                self._persist_key_record(dept, recovery_kid)
                attack_description = f"Attacker used revoked key '{old_kid}' (revoked at {revoke_ts}) to forge a new 7/12 entry timestamped {forge_ts}."

            elif attack_type == "split_view_fork":
                # Honest checkpoint A (current DB)
                cp_a = self._get_latest_cp(origin)
                # Build an alternate forked MerkleLog of the EXACT SAME SIZE with 1 mutated entry
                fork_log = MerkleLog()
                for idx, r in enumerate(rows):
                    if idx == target_idx:
                        e = json.loads(r["entry_json"])
                        e["commit"] = "aa" * 32
                        fork_raw = json.dumps(e, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
                        fork_log.append(fork_raw)
                    else:
                        fork_log.append(r["entry_json"].encode("utf-8"))

                log_kid, log_priv = self.key_registry.get_active_signing_key(f"LOG:{origin}")
                cp_b = sign_checkpoint(origin, log_kid, fork_log, log_priv, ts=cp_a.ts, size=cp_a.size)
                gossip_status, gossip_detail = gossip_compare(cp_a, cp_b, self.key_registry.log_key_resolver)
                self._fork_checkpoints = [cp_a.to_dict(), cp_b.to_dict()]
                naive_res = self.naive.check_single_checkpoint(cp_b, self.key_registry.log_key_resolver)
                return {
                    "attack_type": attack_type,
                    "description": f"Equivocation attack: compromised log operator signed TWO different roots for exact same size {cp_a.size} (shown to Citizen A vs Citizen B).",
                    "sakshi_verdict": {
                        "detected": gossip_status == "FORK",
                        "alert": "SPLIT_VIEW_EQUIVOCATION" if gossip_status == "FORK" else gossip_status,
                        "explanation": gossip_detail,
                        "checkpoint_a": cp_a.to_dict(),
                        "checkpoint_b": cp_b.to_dict(),
                    },
                    "naive_verdict": naive_res,
                    "tamper_trace": {
                        "tampered_index": target_idx,
                        "expected_root_hex": cp_a.root.hex(),
                        "db_root_hex": cp_b.root.hex(),
                        "root_mismatch": True,
                        "alert": "SPLIT_VIEW_EQUIVOCATION",
                        "steps": fork_log.trace_inclusion_path(target_idx, len(fork_log))["steps"],
                    },
                    "can_restore": True,
                }

            # For DB mutation attacks, run BOTH Sakshi independent Monitor and Naive DB Checker
            db_entries = self._entries_bytes(origin)
            audit_res = self._audit_origin_internal(origin)
            naive_res = self.naive.check_entries(db_entries, self.key_registry)

            return {
                "attack_type": attack_type,
                "description": attack_description,
                "sakshi_verdict": {
                    "detected": not audit_res["ok"],
                    "alert": audit_res["report"].get("alert"),
                    "explanation": audit_res["report"].get("human_explanation"),
                    "report": audit_res["report"],
                },
                "naive_verdict": naive_res,
                "tamper_trace": audit_res["tamper_trace"],
                "can_restore": True,
            }

    def _pick_attack_target_index(self, rows: List[Dict[str, Any]], target_record_id: Optional[str]) -> int:
        if target_record_id:
            for r in rows:
                if r["record_id"] == target_record_id:
                    return r["leaf_index"]
        return 0

    def restore_clean_state(self) -> Dict[str, Any]:
        """1-click reset after Red-Team tampering: wipes DB, rebuilds keys/logs/monitors, re-seeds."""
        with self._lock:
            self.db.clear_all_tables()
            self.logs = {
                MH_ORIGIN: MerkleLog(),
                KA_ORIGIN: MerkleLog(),
            }
            self.smts = {
                MH_ORIGIN: SparseMerkleTree(),
                KA_ORIGIN: SparseMerkleTree(),
            }
            self._last_ts = 0
            self._last_tamper_trace = {MH_ORIGIN: None, KA_ORIGIN: None}
            self._fork_checkpoints = []
            self._register_default_keys()
            self._init_monitors()
            seeded = seed_initial_data(self)
            return {
                "status": "restored",
                "message": "Clean synthetic state restored across Maharashtra and Karnataka logs.",
                "seeded": {
                    "mh_records": len(seeded["mh_records"]),
                    "ka_records": len(seeded["ka_records"]),
                    "mh_log_size": len(self.logs[MH_ORIGIN]),
                    "ka_log_size": len(self.logs[KA_ORIGIN]),
                },
                "health": self.health(),
            }
