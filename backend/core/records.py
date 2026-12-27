"""
Zero-PII Public Log Entries, Per-Field Salted Selective Disclosure,
AES-256-GCM Crypto-Shredding (DPDP erasure-friendly design), and Strict Version Chains.
"""
from __future__ import annotations

import json
import os
from typing import Any, Dict, List, Optional, Sequence, Tuple

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from .keys import KeyRegistry
from .merkle import leaf_hash, sha256

RECORD_STATUSES = {"ISSUED", "CORRECTED", "REVOKED"}
ALL_ENTRY_STATUSES = RECORD_STATUSES | {"FEDERATION_ANCHOR"}


def canonical_json(obj: Any) -> bytes:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


# ------------------------------------------- Per-Field Salted Commitments
def generate_field_salts(fields: Dict[str, str]) -> Dict[str, str]:
    """Generate an independent 16-byte random salt per field for selective disclosure."""
    return {k: os.urandom(16).hex() for k in sorted(fields.keys())}


def compute_field_commit(key: str, value: str, salt_hex: str) -> str:
    salt = bytes.fromhex(salt_hex)
    return sha256(f"sakshi-field/v1:{key}:{value}:".encode("utf-8") + salt).hex()


def compute_record_commit(fields: Dict[str, str], salts: Dict[str, str]) -> Tuple[str, Dict[str, str]]:
    if set(fields.keys()) != set(salts.keys()):
        raise ValueError("Fields and salts must have identical keys")
    field_commits = {
        k: compute_field_commit(k, str(fields[k]), salts[k])
        for k in sorted(fields.keys())
    }
    record_commit = sha256(b"sakshi-record/v1:" + canonical_json(field_commits)).hex()
    return record_commit, field_commits


def create_disclosure_bundle(
    fields: Dict[str, str],
    salts: Dict[str, str],
    reveal_keys: Sequence[str],
) -> Dict[str, Any]:
    """
    Create a selective disclosure proof bundle:
    - Revealed fields include plaintext value + per-field salt.
    - Hidden fields include ONLY their salted hash (zero plaintext leaked).
    """
    reveal_set = set(reveal_keys)
    revealed: Dict[str, Dict[str, str]] = {}
    hidden_commits: Dict[str, str] = {}
    for k in sorted(fields.keys()):
        if k in reveal_set:
            revealed[k] = {"value": str(fields[k]), "salt": salts[k]}
        else:
            hidden_commits[k] = compute_field_commit(k, str(fields[k]), salts[k])
    return {
        "revealed": revealed,
        "hidden_commits": hidden_commits,
    }


def verify_disclosure_bundle(bundle: Dict[str, Any], expected_record_commit: str) -> Tuple[bool, str]:
    try:
        revealed = bundle["revealed"]
        hidden_commits = bundle["hidden_commits"]
        if set(revealed.keys()) & set(hidden_commits.keys()):
            return False, "Overlapping revealed and hidden field keys"
        all_commits: Dict[str, str] = dict(hidden_commits)
        for k, item in revealed.items():
            all_commits[k] = compute_field_commit(k, str(item["value"]), item["salt"])
        recomputed = sha256(b"sakshi-record/v1:" + canonical_json(all_commits)).hex()
        if recomputed == expected_record_commit:
            return True, f"Verified {len(revealed)} revealed field(s) while keeping {len(hidden_commits)} field(s) private"
        return False, "Selective disclosure commitment mismatch — a revealed field was tampered with"
    except Exception as exc:
        return False, f"Malformed disclosure bundle: {exc}"


# ------------------------------------------- Crypto-Shredding (DPDP Design)
def encrypt_vault_payload(plaintext_dict: Dict[str, Any]) -> Tuple[bytes, bytes, bytes]:
    """Encrypt PII + salts using a unique per-record AES-256-GCM key."""
    dek = AESGCM.generate_key(bit_length=256)
    nonce = os.urandom(12)
    ct = AESGCM(dek).encrypt(nonce, canonical_json(plaintext_dict), None)
    return dek, nonce, ct


def decrypt_vault_payload(dek: Optional[bytes], nonce: bytes, ciphertext: bytes) -> Optional[Dict[str, Any]]:
    """Returns None if the per-record key has been shredded (DPDP erasure)."""
    if dek is None:
        return None
    try:
        pt = AESGCM(dek).decrypt(nonce, ciphertext, None)
        return json.loads(pt.decode("utf-8"))
    except Exception:
        return None


# ------------------------------------------- Public Zero-PII Log Entries
def signing_payload_for_entry(
    dept: str,
    record_id: str,
    version: int,
    status: str,
    record_commit: str,
    prev_leaf_hex: str,
    issued_at: int,
    issuer_kid: str,
) -> bytes:
    return canonical_json({
        "at": issued_at,
        "commit": record_commit,
        "dept": dept,
        "kid": issuer_kid,
        "prev": prev_leaf_hex,
        "rid": record_id,
        "status": status,
        "v": version,
    })


def make_log_entry(
    dept: str,
    record_id: str,
    version: int,
    status: str,
    record_commit: str,
    prev_leaf_hex: str,
    issued_at: int,
    issuer_kid: str,
    issuer_sig_hex: str,
) -> bytes:
    """Canonical JSON of one public log entry. Strictly ZERO personal data."""
    return canonical_json({
        "at": issued_at,
        "commit": record_commit,
        "dept": dept,
        "isig": issuer_sig_hex,
        "kid": issuer_kid,
        "prev": prev_leaf_hex,
        "rid": record_id,
        "status": status,
        "v": version,
    })


def sign_and_make_entry(
    dept: str,
    record_id: str,
    version: int,
    status: str,
    record_commit: str,
    prev_leaf_hex: str,
    issued_at: int,
    issuer_kid: str,
    issuer_priv_key: Ed25519PrivateKey,
) -> bytes:
    payload = signing_payload_for_entry(
        dept, record_id, version, status, record_commit, prev_leaf_hex, issued_at, issuer_kid
    )
    sig_hex = issuer_priv_key.sign(payload).hex()
    return make_log_entry(
        dept, record_id, version, status, record_commit, prev_leaf_hex, issued_at, issuer_kid, sig_hex
    )


def check_version_chain(
    entries: Sequence[bytes],
    key_registry: Optional[KeyRegistry] = None,
) -> List[Tuple[int, str]]:
    """
    Validate strict append-only version rules & issuer signatures across log entries.
    Fixes audit bug: blocks v1 with REVOKED/non-empty prev, invalid statuses,
    and v2 timestamp backdating (at < prev_at).
    """
    problems: List[Tuple[int, str]] = []
    # (dept, rid) -> (leaf_hex, version, status, issued_at)
    last: Dict[Tuple[str, str], Tuple[str, int, str, int]] = {}

    for i, raw in enumerate(entries):
        try:
            e = json.loads(raw.decode("utf-8"))
        except Exception:
            problems.append((i, "malformed JSON entry"))
            continue

        status = e.get("status")
        if status == "FEDERATION_ANCHOR":
            continue
        if status not in RECORD_STATUSES:
            problems.append((i, f"invalid status '{status}'"))
            continue

        dept = e.get("dept")
        rid = e.get("rid")
        v = e.get("v")
        prev = e.get("prev")
        at = e.get("at")
        commit = e.get("commit")
        kid = e.get("kid")
        isig = e.get("isig")

        if not isinstance(v, int) or v < 1 or not isinstance(at, int) or at < 0:
            problems.append((i, "invalid version or timestamp"))
            continue

        if key_registry is not None:
            payload = signing_payload_for_entry(dept, rid, v, status, commit, prev, at, kid)
            ok_sig, reason = key_registry.verify_issuer_signature(dept, kid, payload, isig or "", at)
            if not ok_sig:
                problems.append((i, f"issuer key check failed: {reason}"))

        key = (dept, rid)
        if v == 1:
            if key in last:
                problems.append((i, "v1 re-issued for existing record"))
            if status != "ISSUED":
                problems.append((i, f"v1 must have status ISSUED, got {status}"))
            if prev != "":
                problems.append((i, "v1 must have empty prev link"))
        else:
            if key not in last:
                problems.append((i, "version without predecessor"))
            else:
                prev_lh, prev_v, prev_status, prev_at = last[key]
                if prev_status == "REVOKED":
                    problems.append((i, "entry after revocation"))
                elif prev != prev_lh or v != prev_v + 1:
                    problems.append((i, "broken link to previous version"))
                elif status not in {"CORRECTED", "REVOKED"}:
                    problems.append((i, f"v{v} cannot have status {status}"))
                elif at < prev_at:
                    problems.append((i, f"version timestamp backdated ({at} < {prev_at})"))

        last[key] = (leaf_hash(raw).hex(), v, status, at)

    return problems
