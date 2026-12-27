"""
256-bit Sparse Merkle Tree (Verifiable Latest-Version & Revocation Map).
Cryptographically proves: "This certificate is the LATEST version and is NOT revoked."
Stops replay of an authentic old v1 certificate after v2 or REVOKED has been logged.
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

from .merkle import sha256
from .records import canonical_json

SMT_DEPTH = 256
EMPTY_VALUE = b"\x00" * 32


def _smt_leaf_hash(key: bytes, value: bytes) -> bytes:
    return sha256(b"\x03" + key + value)


def _smt_node_hash(left: bytes, right: bytes) -> bytes:
    return sha256(b"\x02" + left + right)


def _build_default_hashes() -> List[bytes]:
    # defaults[0] = empty leaf (depth 256 from root), defaults[256] = empty root
    defaults = [EMPTY_VALUE]
    for _ in range(SMT_DEPTH):
        defaults.append(_smt_node_hash(defaults[-1], defaults[-1]))
    return defaults


DEFAULT_HASHES: List[bytes] = _build_default_hashes()


def smt_key(dept: str, record_id: str) -> bytes:
    """Deterministic 256-bit SMT key for a (dept, record_id) pair."""
    return sha256(f"sakshi-smt-key/v1:{dept}:{record_id}".encode("utf-8"))


def smt_value(latest_version: int, status: str, latest_leaf_hex: str) -> bytes:
    """Deterministic 32-byte commitment to the latest status of a record."""
    return sha256(
        b"sakshi-smt-val/v1:"
        + canonical_json({
            "latest_leaf": latest_leaf_hex,
            "latest_v": latest_version,
            "status": status,
        })
    )


def _key_bits(key: bytes) -> List[int]:
    """Return 256 bits from MSB (root level) to LSB (leaf level)."""
    val = int.from_bytes(key, "big")
    return [(val >> (255 - i)) & 1 for i in range(SMT_DEPTH)]


class SparseMerkleTree:
    """Compact pure-Python 256-bit Sparse Merkle Tree storing only non-default nodes."""

    def __init__(self) -> None:
        # (height_from_leaf, node_index_at_that_height) -> 32-byte hash
        # height 0 = leaf, height 256 = root
        self._nodes: Dict[Tuple[int, int], bytes] = {}
        self._values: Dict[bytes, bytes] = {}

    def root(self) -> bytes:
        return self._nodes.get((SMT_DEPTH, 0), DEFAULT_HASHES[SMT_DEPTH])

    def get_value(self, key: bytes) -> Optional[bytes]:
        return self._values.get(key)

    def update(self, key: bytes, value: bytes) -> bytes:
        if len(key) != 32 or len(value) != 32:
            raise ValueError("SMT key and value must each be 32 bytes")
        self._values[key] = value
        idx = int.from_bytes(key, "big")
        cur = _smt_leaf_hash(key, value)
        self._nodes[(0, idx)] = cur

        for h in range(SMT_DEPTH):
            sib_idx = idx ^ 1
            sib_hash = self._nodes.get((h, sib_idx), DEFAULT_HASHES[h])
            if idx & 1:
                cur = _smt_node_hash(sib_hash, cur)
            else:
                cur = _smt_node_hash(cur, sib_hash)
            idx >>= 1
            self._nodes[(h + 1, idx)] = cur
        return cur

    def get_proof(self, key: bytes) -> Dict[str, Any]:
        """Compressed SMT proof: 32-byte bitmask + only non-default sibling hashes."""
        if len(key) != 32:
            raise ValueError("SMT key must be 32 bytes")
        idx = int.from_bytes(key, "big")
        bitmask = 0
        siblings: List[str] = []
        for h in range(SMT_DEPTH):
            sib_idx = idx ^ 1
            sib_hash = self._nodes.get((h, sib_idx))
            if sib_hash is not None and sib_hash != DEFAULT_HASHES[h]:
                bitmask |= 1 << h
                siblings.append(sib_hash.hex())
            idx >>= 1

        val = self._values.get(key)
        return {
            "key_hex": key.hex(),
            "value_hex": val.hex() if val is not None else None,
            "bitmask_hex": bitmask.to_bytes(32, "big").hex(),
            "siblings_hex": siblings,
            "smt_root_hex": self.root().hex(),
        }


def verify_smt_proof(
    root: bytes,
    key: bytes,
    expected_value: Optional[bytes],
    proof: Dict[str, Any],
) -> bool:
    """
    Verify compressed 256-bit SMT proof against a trusted SMT root.
    - expected_value = 32-byte hash: proves key currently maps to expected_value.
    - expected_value = None: proves key does not exist (non-membership).
    """
    if len(root) != 32 or len(key) != 32:
        return False
    try:
        bitmask = int.from_bytes(bytes.fromhex(proof["bitmask_hex"]), "big")
        siblings = [bytes.fromhex(s) for s in proof["siblings_hex"]]
        if any(len(s) != 32 for s in siblings):
            return False
    except Exception:
        return False

    idx = int.from_bytes(key, "big")
    cur = EMPTY_VALUE if expected_value is None else _smt_leaf_hash(key, expected_value)
    sib_iter = iter(siblings)

    for h in range(SMT_DEPTH):
        if (bitmask >> h) & 1:
            try:
                sib_hash = next(sib_iter)
            except StopIteration:
                return False
        else:
            sib_hash = DEFAULT_HASHES[h]

        if idx & 1:
            cur = _smt_node_hash(sib_hash, cur)
        else:
            cur = _smt_node_hash(cur, sib_hash)
        idx >>= 1

    # Ensure no trailing unused siblings
    try:
        next(sib_iter)
        return False
    except StopIteration:
        pass

    return cur == root
