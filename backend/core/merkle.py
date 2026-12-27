"""
RFC 6962 / RFC 9162 Append-Only Merkle Log (Hardened Core).
Fixes audit bugs: strict index/size/hash-length bounds, cache invalidation,
and visual inclusion path tracing for the interactive frontend tree.
"""
from __future__ import annotations

import hashlib
from typing import Any, Dict, List, Optional, Sequence, Tuple


def sha256(data: bytes) -> bytes:
    return hashlib.sha256(data).digest()


def leaf_hash(data: bytes) -> bytes:
    """RFC 6962 domain-separated leaf hash: SHA-256(0x00 || data)."""
    return sha256(b"\x00" + data)


def node_hash(left: bytes, right: bytes) -> bytes:
    """RFC 6962 domain-separated internal node hash: SHA-256(0x01 || L || R)."""
    return sha256(b"\x01" + left + right)


EMPTY_ROOT = sha256(b"")


def _lpt(n: int) -> int:
    """Largest power of two strictly less than n (for n >= 2)."""
    return 1 << ((n - 1).bit_length() - 1)


def _is_hash32(val: Any) -> bool:
    return isinstance(val, (bytes, bytearray)) and len(val) == 32


class MerkleLog:
    """Append-only RFC 6962/9162 Merkle tree with power-of-two subtree caching."""

    def __init__(self) -> None:
        self.leaves: List[bytes] = []
        self._cache: Dict[Tuple[int, int], bytes] = {}

    def __len__(self) -> int:
        return len(self.leaves)

    def invalidate_cache(self) -> None:
        """Clear cached subtree hashes (used after simulated red-team mutations)."""
        self._cache.clear()

    def append(self, data: bytes) -> int:
        self.leaves.append(leaf_hash(data))
        return len(self.leaves) - 1

    def append_hash(self, h: bytes) -> int:
        if not _is_hash32(h):
            raise ValueError("Leaf hash must be exactly 32 bytes")
        self.leaves.append(bytes(h))
        return len(self.leaves) - 1

    def _h(self, lo: int, n: int) -> bytes:
        if n == 1:
            return self.leaves[lo]
        full = (n & (n - 1)) == 0
        if full and (lo, n) in self._cache:
            return self._cache[(lo, n)]
        k = _lpt(n)
        h = node_hash(self._h(lo, k), self._h(lo + k, n - k))
        if full:
            self._cache[(lo, n)] = h
        return h

    def root(self, size: Optional[int] = None) -> bytes:
        size = len(self) if size is None else size
        if size < 0 or size > len(self):
            raise ValueError(f"Invalid tree size {size} for log of length {len(self)}")
        if size == 0:
            return EMPTY_ROOT
        return self._h(0, size)

    def inclusion_proof(self, index: int, size: Optional[int] = None) -> List[bytes]:
        size = len(self) if size is None else size
        if not (0 <= index < size <= len(self)):
            raise ValueError(f"Invalid inclusion proof args: index={index}, size={size}, len={len(self)}")

        def path(m: int, lo: int, n: int) -> List[bytes]:
            if n == 1:
                return []
            k = _lpt(n)
            if m < k:
                return path(m, lo, k) + [self._h(lo + k, n - k)]
            return path(m - k, lo + k, n - k) + [self._h(lo, k)]

        return path(index, 0, size)

    def consistency_proof(self, old: int, new: Optional[int] = None) -> List[bytes]:
        new = len(self) if new is None else new
        if old == 0 and 0 <= new <= len(self):
            return []
        if not (0 < old <= new <= len(self)):
            raise ValueError(f"Invalid consistency proof args: old={old}, new={new}, len={len(self)}")

        def sub(m: int, lo: int, n: int, b: bool) -> List[bytes]:
            if m == n:
                return [] if b else [self._h(lo, n)]
            k = _lpt(n)
            if m <= k:
                return sub(m, lo, k, b) + [self._h(lo + k, n - k)]
            return sub(m - k, lo + k, n - k, False) + [self._h(lo, k)]

        return sub(old, 0, new, True)

    def trace_inclusion_path(self, index: int, size: Optional[int] = None) -> Dict[str, Any]:
        """Return step-by-step Merkle proof path for interactive SVG visualization."""
        size = len(self) if size is None else size
        proof = self.inclusion_proof(index, size)
        leaf_h = self.leaves[index]
        steps: List[Dict[str, Any]] = []

        fn, sn, r = index, size - 1, leaf_h
        for level, p in enumerate(proof, start=1):
            if (fn & 1) or fn == sn:
                sibling_side = "left"
                combined = node_hash(p, r)
                if not (fn & 1):
                    while not (fn & 1) and fn != 0:
                        fn >>= 1
                        sn >>= 1
            else:
                sibling_side = "right"
                combined = node_hash(r, p)
            steps.append({
                "level": level,
                "current_hex": r.hex(),
                "sibling_hex": p.hex(),
                "sibling_side": sibling_side,
                "parent_hex": combined.hex(),
            })
            r = combined
            fn >>= 1
            sn >>= 1

        return {
            "leaf_index": index,
            "tree_size": size,
            "leaf_hash": leaf_h.hex(),
            "root_hash": self.root(size).hex(),
            "proof_length": len(proof),
            "steps": steps,
        }


def verify_inclusion(
    leaf_h: bytes,
    index: int,
    size: int,
    proof: Sequence[bytes],
    root: bytes,
) -> bool:
    """RFC 9162 section 2.1.3.2 with strict input validation."""
    if not isinstance(index, int) or not isinstance(size, int) or isinstance(index, bool) or isinstance(size, bool):
        return False
    if size <= 0 or index < 0 or index >= size:
        return False
    if not _is_hash32(leaf_h) or not _is_hash32(root):
        return False
    if any(not _is_hash32(p) for p in proof):
        return False

    fn, sn, r = index, size - 1, bytes(leaf_h)
    for p in proof:
        if sn == 0:
            return False
        if (fn & 1) or fn == sn:
            r = node_hash(bytes(p), r)
            if not (fn & 1):
                while not (fn & 1) and fn != 0:
                    fn >>= 1
                    sn >>= 1
        else:
            r = node_hash(r, bytes(p))
        fn >>= 1
        sn >>= 1
    return sn == 0 and r == bytes(root)


def verify_consistency(
    old: int,
    new: int,
    old_root: bytes,
    new_root: bytes,
    proof: Sequence[bytes],
) -> bool:
    """RFC 9162 section 2.1.4.2 with strict input validation (supports old == 0)."""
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
            fr = node_hash(c, fr)
            sr = node_hash(c, sr)
            if not (fn & 1):
                while not (fn & 1) and fn != 0:
                    fn >>= 1
                    sn >>= 1
        else:
            sr = node_hash(sr, c)
        fn >>= 1
        sn >>= 1
    return sn == 0 and fr == bytes(old_root) and sr == bytes(new_root)
