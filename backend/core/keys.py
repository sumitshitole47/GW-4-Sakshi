"""
Separate Log Operator Keys & Department Issuer Key Lifecycle Registry.
Supports key creation, rotation, and revocation:
  - Historical records signed BEFORE revocation STILL VERIFY.
  - Forgeries / records timestamped AT OR AFTER revocation FAIL.
"""
from __future__ import annotations

import hashlib
from dataclasses import dataclass, asdict
from typing import Dict, List, Optional, Tuple

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
    Ed25519PublicKey,
)
from cryptography.hazmat.primitives.serialization import (
    Encoding,
    NoEncryption,
    PrivateFormat,
    PublicFormat,
)


def pub_to_hex(pub: Ed25519PublicKey) -> str:
    return pub.public_bytes(Encoding.Raw, PublicFormat.Raw).hex()


def pub_from_hex(hex_str: str) -> Ed25519PublicKey:
    return Ed25519PublicKey.from_public_bytes(bytes.fromhex(hex_str))


def priv_to_bytes(priv: Ed25519PrivateKey) -> bytes:
    return priv.private_bytes(Encoding.Raw, PrivateFormat.Raw, NoEncryption())


def priv_from_bytes(raw: bytes) -> Ed25519PrivateKey:
    return Ed25519PrivateKey.from_private_bytes(raw)


def deterministic_ed25519(seed_text: str) -> Ed25519PrivateKey:
    return Ed25519PrivateKey.from_private_bytes(hashlib.sha256(seed_text.encode("utf-8")).digest())


@dataclass
class KeyRecord:
    entity: str                # e.g. "REV-LAND" or "LOG:sakshi.in/mh-revenue"
    key_id: str                # e.g. "mh-rev-key-1"
    public_key_hex: str
    created_at: int
    revoked_at: Optional[int] = None
    revocation_reason: str = ""
    is_active: bool = True

    def to_public_dict(self) -> Dict:
        return asdict(self)


class KeyRegistry:
    """Manages Ed25519 keys for both Log Operators and Government Departments."""

    def __init__(self) -> None:
        self._records: Dict[Tuple[str, str], KeyRecord] = {}
        self._private_keys: Dict[Tuple[str, str], Ed25519PrivateKey] = {}
        self._active_key_id: Dict[str, str] = {}

    def register_key(
        self,
        entity: str,
        key_id: str,
        private_key: Ed25519PrivateKey,
        created_at: int,
        make_active: bool = True,
    ) -> KeyRecord:
        if (entity, key_id) in self._records:
            raise ValueError(f"Key ({entity}, {key_id}) already registered")
        if make_active and entity in self._active_key_id:
            old_kid = self._active_key_id[entity]
            self._records[(entity, old_kid)].is_active = False

        pub_hex = pub_to_hex(private_key.public_key())
        rec = KeyRecord(
            entity=entity,
            key_id=key_id,
            public_key_hex=pub_hex,
            created_at=created_at,
            is_active=make_active,
        )
        self._records[(entity, key_id)] = rec
        self._private_keys[(entity, key_id)] = private_key
        if make_active:
            self._active_key_id[entity] = key_id
        return rec

    def restore_key(
        self,
        entity: str,
        key_id: str,
        private_key: Ed25519PrivateKey,
        created_at: int,
        revoked_at: Optional[int] = None,
        revocation_reason: str = "",
        is_active: bool = True,
    ) -> KeyRecord:
        """Restore a persisted key record from SQLite without mutating sibling keys."""
        pub_hex = pub_to_hex(private_key.public_key())
        rec = KeyRecord(
            entity=entity,
            key_id=key_id,
            public_key_hex=pub_hex,
            created_at=created_at,
            revoked_at=revoked_at,
            revocation_reason=revocation_reason,
            is_active=bool(is_active),
        )
        self._records[(entity, key_id)] = rec
        self._private_keys[(entity, key_id)] = private_key
        if is_active:
            self._active_key_id[entity] = key_id
        return rec

    def generate_and_register(
        self,
        entity: str,
        key_id: str,
        created_at: int,
        seed: Optional[str] = None,
        make_active: bool = True,
    ) -> KeyRecord:
        priv = deterministic_ed25519(seed) if seed is not None else Ed25519PrivateKey.generate()
        return self.register_key(entity, key_id, priv, created_at, make_active=make_active)

    def rotate_key(
        self,
        entity: str,
        new_key_id: str,
        rotated_at: int,
        revoke_old: bool = False,
        reason: str = "Scheduled key rotation",
        seed: Optional[str] = None,
    ) -> KeyRecord:
        if (entity, new_key_id) in self._records:
            raise ValueError(f"Key ({entity}, {new_key_id}) already registered")
        old_kid = self._active_key_id.get(entity)
        if old_kid is not None:
            old_rec = self._records[(entity, old_kid)]
            old_rec.is_active = False
            if revoke_old and old_rec.revoked_at is None:
                old_rec.revoked_at = rotated_at
                old_rec.revocation_reason = reason
        return self.generate_and_register(entity, new_key_id, rotated_at, seed=seed, make_active=True)

    def revoke_key(self, entity: str, key_id: str, revoked_at: int, reason: str = "Key compromised") -> KeyRecord:
        rec = self._records.get((entity, key_id))
        if rec is None:
            raise KeyError(f"Unknown key ({entity}, {key_id})")
        rec.revoked_at = revoked_at
        rec.revocation_reason = reason
        rec.is_active = False
        if self._active_key_id.get(entity) == key_id:
            del self._active_key_id[entity]
        return rec

    def get_active_signing_key(self, entity: str) -> Tuple[str, Ed25519PrivateKey]:
        kid = self._active_key_id.get(entity)
        if kid is None:
            raise KeyError(f"No active signing key for entity '{entity}'")
        return kid, self._private_keys[(entity, kid)]

    def get_private_key(self, entity: str, key_id: str) -> Ed25519PrivateKey:
        return self._private_keys[(entity, key_id)]

    def get_key_record(self, entity: str, key_id: str) -> Optional[KeyRecord]:
        return self._records.get((entity, key_id))

    def get_public_key(self, entity: str, key_id: str) -> Optional[Ed25519PublicKey]:
        rec = self._records.get((entity, key_id))
        if rec is None:
            return None
        return pub_from_hex(rec.public_key_hex)

    def log_key_resolver(self, origin: str, key_id: str) -> Optional[Ed25519PublicKey]:
        """Resolver callback compatible with checkpoints.verify_checkpoint & gossip_compare."""
        return self.get_public_key(f"LOG:{origin}", key_id)

    def verify_issuer_signature(
        self,
        dept: str,
        key_id: str,
        payload: bytes,
        sig_hex: str,
        issued_at: int,
    ) -> Tuple[bool, str]:
        rec = self._records.get((dept, key_id))
        if rec is None:
            return False, f"UNKNOWN_ISSUER_KEY: ({dept}, {key_id})"
        if issued_at < rec.created_at:
            return False, f"ISSUED_BEFORE_KEY_CREATION: issued_at={issued_at} < created_at={rec.created_at}"
        if rec.revoked_at is not None and issued_at >= rec.revoked_at:
            return False, f"KEY_REVOKED_BEFORE_ISSUANCE: key '{key_id}' revoked at {rec.revoked_at} ({rec.revocation_reason})"
        try:
            sig = bytes.fromhex(sig_hex)
            if len(sig) != 64:
                return False, "INVALID_ISSUER_SIGNATURE_LENGTH"
            pub_from_hex(rec.public_key_hex).verify(sig, payload)
        except (ValueError, InvalidSignature):
            return False, "INVALID_ISSUER_SIGNATURE"

        if rec.revoked_at is not None:
            return True, "VALID_HISTORICAL_PRE_REVOCATION"
        return True, "VALID"

    def list_public_keys(self, entity: Optional[str] = None) -> List[Dict]:
        out = []
        for (ent, _), rec in self._records.items():
            if entity is None or ent == entity:
                out.append(rec.to_public_dict())
        return sorted(out, key=lambda x: (x["entity"], x["created_at"], x["key_id"]))
