"""
Signed Checkpoints (Signed Tree Heads), Compact Offline QR Codec, and QR-Gossip Fork Detector.
Fixes audit bugs: newline injection prevention, strict compact deserialization,
key_id binding, and origin-mismatch rejection in gossip_compare.
"""
from __future__ import annotations

import base64
import struct
import time
from dataclasses import dataclass
from typing import Any, Callable, Dict, Optional, Sequence, Tuple, Union

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
    Ed25519PublicKey,
)

from .merkle import MerkleLog, verify_consistency

KeyResolver = Union[
    Ed25519PublicKey,
    Callable[[str, str], Optional[Ed25519PublicKey]],
]


def _validate_ascii_token(val: str, name: str, max_len: int) -> None:
    if not isinstance(val, str) or not val or len(val) > max_len:
        raise ValueError(f"{name} must be a non-empty string up to {max_len} chars")
    if any(ch in val for ch in ("\n", "\r", "\x00")):
        raise ValueError(f"{name} must not contain control or newline characters")
    try:
        val.encode("ascii")
    except UnicodeEncodeError as exc:
        raise ValueError(f"{name} must be pure ASCII") from exc


@dataclass
class Checkpoint:
    origin: str
    key_id: str
    size: int
    root: bytes
    ts: int
    sig: bytes = b""

    def __post_init__(self) -> None:
        _validate_ascii_token(self.origin, "origin", 128)
        _validate_ascii_token(self.key_id, "key_id", 64)
        if not isinstance(self.size, int) or isinstance(self.size, bool) or self.size < 0:
            raise ValueError("size must be a non-negative integer")
        if not isinstance(self.ts, int) or isinstance(self.ts, bool) or self.ts < 0:
            raise ValueError("ts must be a non-negative integer")
        if not isinstance(self.root, (bytes, bytearray)) or len(self.root) != 32:
            raise ValueError("root must be exactly 32 bytes")
        self.root = bytes(self.root)
        if not isinstance(self.sig, (bytes, bytearray)) or len(self.sig) not in (0, 64):
            raise ValueError("sig must be empty or exactly 64 bytes")
        self.sig = bytes(self.sig)

    def body(self) -> bytes:
        """Canonical C2SP-style signed note payload (newline-safe)."""
        return (
            f"sakshi/v1\n{self.origin}\n{self.key_id}\n{self.size}\n{self.root.hex()}\n{self.ts}\n"
        ).encode("ascii")

    def to_compact(self) -> bytes:
        """
        Compact binary format for QR codes:
        8B size | 8B ts | 2B origin_len | 2B kid_len | 32B root | 64B sig | origin | key_id
        Typical size: ~143 bytes (~192 base64url chars), fits cleanly in a single QR code.
        """
        if len(self.sig) != 64:
            raise ValueError("Cannot serialize unsigned checkpoint to compact binary")
        origin_b = self.origin.encode("ascii")
        kid_b = self.key_id.encode("ascii")
        return (
            struct.pack(">QQHH", self.size, self.ts, len(origin_b), len(kid_b))
            + self.root
            + self.sig
            + origin_b
            + kid_b
        )

    @staticmethod
    def from_compact(data: bytes) -> "Checkpoint":
        if not isinstance(data, (bytes, bytearray)) or len(data) < 116:
            raise ValueError("Compact checkpoint payload too short (expected >= 116 bytes)")
        size, ts, origin_len, kid_len = struct.unpack(">QQHH", data[:20])
        expected_len = 116 + origin_len + kid_len
        if len(data) != expected_len:
            raise ValueError(f"Compact checkpoint length mismatch: got {len(data)}, expected {expected_len}")
        root = bytes(data[20:52])
        sig = bytes(data[52:116])
        try:
            origin = bytes(data[116 : 116 + origin_len]).decode("ascii")
            key_id = bytes(data[116 + origin_len : expected_len]).decode("ascii")
        except UnicodeDecodeError as exc:
            raise ValueError("Malformed ASCII origin/key_id in compact checkpoint") from exc
        return Checkpoint(origin=origin, key_id=key_id, size=size, root=root, ts=ts, sig=sig)

    def to_qr_string(self) -> str:
        return base64.urlsafe_b64encode(self.to_compact()).decode("ascii")

    @staticmethod
    def from_qr_string(payload: str) -> "Checkpoint":
        if not isinstance(payload, str) or not payload.strip():
            raise ValueError("Empty QR checkpoint string")
        cleaned = payload.strip()
        pad = "=" * (-len(cleaned) % 4)
        try:
            raw = base64.urlsafe_b64decode(cleaned + pad)
        except Exception as exc:
            raise ValueError("Invalid base64url QR checkpoint string") from exc
        return Checkpoint.from_compact(raw)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "origin": self.origin,
            "key_id": self.key_id,
            "size": self.size,
            "root_hex": self.root.hex(),
            "ts": self.ts,
            "sig_hex": self.sig.hex(),
            "compact_bytes": len(self.to_compact()) if len(self.sig) == 64 else 0,
            "qr_payload": self.to_qr_string() if len(self.sig) == 64 else "",
        }

    @staticmethod
    def from_dict(d: Dict[str, Any]) -> "Checkpoint":
        return Checkpoint(
            origin=d["origin"],
            key_id=d["key_id"],
            size=int(d["size"]),
            root=bytes.fromhex(d["root_hex"]),
            ts=int(d["ts"]),
            sig=bytes.fromhex(d.get("sig_hex", "")),
        )


def sign_checkpoint(
    origin: str,
    key_id: str,
    log: MerkleLog,
    key: Ed25519PrivateKey,
    ts: Optional[int] = None,
    size: Optional[int] = None,
) -> Checkpoint:
    actual_size = len(log) if size is None else size
    cp = Checkpoint(
        origin=origin,
        key_id=key_id,
        size=actual_size,
        root=log.root(actual_size),
        ts=int(time.time()) if ts is None else ts,
    )
    cp.sig = key.sign(cp.body())
    return cp


def _resolve_pub(resolver: KeyResolver, cp: Checkpoint) -> Optional[Ed25519PublicKey]:
    if isinstance(resolver, Ed25519PublicKey):
        return resolver
    return resolver(cp.origin, cp.key_id)


def verify_checkpoint(cp: Checkpoint, resolver: KeyResolver) -> bool:
    if len(cp.sig) != 64:
        return False
    pub = _resolve_pub(resolver, cp)
    if pub is None:
        return False
    try:
        pub.verify(cp.sig, cp.body())
        return True
    except InvalidSignature:
        return False


def gossip_compare(
    cp_a: Checkpoint,
    cp_b: Checkpoint,
    resolver: KeyResolver,
    consistency: Optional[Sequence[bytes]] = None,
) -> Tuple[str, str]:
    """
    Compare two checkpoints exchanged offline via QR-gossip.
    Returns (status, detail) where status is one of:
      'DIFFERENT_ORIGIN' | 'BAD_SIGNATURE' | 'OK' | 'FORK' | 'NEED_PROOF'
    """
    if cp_a.origin != cp_b.origin:
        return (
            "DIFFERENT_ORIGIN",
            f"Cannot compare checkpoints from different logs: '{cp_a.origin}' vs '{cp_b.origin}'",
        )
    if not (verify_checkpoint(cp_a, resolver) and verify_checkpoint(cp_b, resolver)):
        return ("BAD_SIGNATURE", "At least one checkpoint failed Ed25519 signature verification")

    if cp_a.size == cp_b.size:
        if cp_a.root == cp_b.root:
            return ("OK", "Identical signed checkpoints — both citizens saw the exact same log")
        return (
            "FORK",
            "SPLIT-VIEW EQUIVOCATION PROVEN: Two validly signed checkpoints of the exact same size have different Merkle roots!",
        )

    small, big = (cp_a, cp_b) if cp_a.size < cp_b.size else (cp_b, cp_a)
    if consistency is None:
        return (
            "NEED_PROOF",
            f"Tree sizes differ ({small.size} vs {big.size}); an RFC 6962 consistency proof is needed to verify history was not rewritten",
        )
    if verify_consistency(small.size, big.size, small.root, big.root, consistency):
        return (
            "OK",
            f"Consistency proof valid: log grew honestly from size {small.size} to {big.size}",
        )
    return (
        "FORK",
        f"CONSISTENCY PROOF FAILED: Log history between size {small.size} and {big.size} was rewritten!",
    )
