"""
Independent Public Transparency Monitor (Hardened).
Fixes audit bugs:
  - Handles empty log (0 -> N) growth cleanly without crashing
  - Rejects backdated checkpoint timestamps (cp.ts < accepted.ts)
  - Classifies exact tamper type (DELETED / MODIFIED / REORDERED / INSERTED_RETROACTIVELY)
  - Verifies both checkpoint signatures and per-record department issuer signatures
"""
from __future__ import annotations

import time
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .checkpoints import Checkpoint, KeyResolver, verify_checkpoint
from .keys import KeyRegistry
from .merkle import MerkleLog, leaf_hash, verify_consistency
from .records import check_version_chain


class Monitor:
    """Independent auditor outside the department trust boundary."""

    def __init__(
        self,
        origin: str,
        log_key_resolver: KeyResolver,
        key_registry: Optional[KeyRegistry] = None,
    ) -> None:
        self.origin = origin
        self.log_key_resolver = log_key_resolver
        self.key_registry = key_registry
        self.mirror: List[bytes] = []
        self.accepted: Optional[Checkpoint] = None
        self.alerts: List[Dict[str, Any]] = []
        self.audit_count: int = 0

    def _record_alert(self, evidence: Dict[str, Any]) -> Tuple[bool, Dict[str, Any]]:
        ev = dict(evidence)
        ev["detected_at"] = int(time.time())
        self.alerts.append(ev)
        return False, ev

    def _classify_mirror_mismatch(self, hashes: List[bytes], idx: int) -> Dict[str, Any]:
        expected = self.mirror[idx]
        found = hashes[idx]
        m_len = len(self.mirror)

        # Case 1: Record deleted from middle/start (mirror[idx+1] shifted into idx)
        if len(hashes) < m_len and (idx + 1 < m_len and found == self.mirror[idx + 1]):
            return {
                "alert": "RECORD_DELETED",
                "index": idx,
                "expected_leaf": expected.hex(),
                "found_leaf": found.hex(),
                "human_explanation": f"Entry #{idx} was silently deleted from the department database.",
            }

        # Case 2: Retroactive insertion (expected leaf shifted to idx+1 or later)
        if len(hashes) > m_len and expected in hashes[idx + 1 : idx + 5]:
            return {
                "alert": "RECORD_INSERTED_RETROACTIVELY",
                "index": idx,
                "expected_leaf": expected.hex(),
                "found_leaf": found.hex(),
                "human_explanation": f"A forged entry was inserted retroactively at position #{idx}, shifting historical records.",
            }

        # Case 3: Entries reordered (same multiset of hashes in mirrored prefix)
        if len(hashes) >= m_len and sorted(hashes[:m_len]) == sorted(self.mirror):
            return {
                "alert": "RECORD_REORDERED",
                "index": idx,
                "expected_leaf": expected.hex(),
                "found_leaf": found.hex(),
                "human_explanation": f"Historical entries were reordered starting at position #{idx}.",
            }

        # Case 4: Content or timestamp modified in-place
        return {
            "alert": "RECORD_MODIFIED",
            "index": idx,
            "expected_leaf": expected.hex(),
            "found_leaf": found.hex(),
            "human_explanation": f"Entry #{idx} was altered or backdated after being logged.",
        }

    def audit(self, db_entries: Sequence[bytes], cp: Checkpoint) -> Tuple[bool, Dict[str, Any]]:
        """Audit the department database snapshot against a signed checkpoint."""
        self.audit_count += 1

        if not verify_checkpoint(cp, self.log_key_resolver):
            return self._record_alert({
                "alert": "BAD_CHECKPOINT_SIGNATURE",
                "human_explanation": "Checkpoint Ed25519 signature is invalid or signed by an untrusted key.",
            })

        if cp.origin != self.origin:
            return self._record_alert({
                "alert": "WRONG_ORIGIN",
                "expected_origin": self.origin,
                "found_origin": cp.origin,
                "human_explanation": f"Checkpoint origin '{cp.origin}' does not match watched log '{self.origin}'.",
            })

        # Monotonic timestamp check (fixes audit bug #3)
        if self.accepted is not None and cp.ts < self.accepted.ts:
            return self._record_alert({
                "alert": "CHECKPOINT_TIMESTAMP_BACKDATED",
                "old_ts": self.accepted.ts,
                "new_ts": cp.ts,
                "human_explanation": f"Checkpoint timestamp moved backwards ({cp.ts} < {self.accepted.ts}).",
            })

        hashes = [leaf_hash(r) for r in db_entries]

        # 1) Compare against independently mirrored leaves
        for i, h in enumerate(self.mirror):
            if i >= len(hashes):
                return self._record_alert({
                    "alert": "RECORD_DELETED_OR_TRUNCATED",
                    "index": i,
                    "expected_leaf": h.hex(),
                    "db_size": len(hashes),
                    "human_explanation": f"Log was truncated or entry #{i} was deleted (DB now has {len(hashes)} records, mirror expects >= {len(self.mirror)}).",
                })
            if hashes[i] != h:
                return self._record_alert(self._classify_mirror_mismatch(hashes, i))

        # 2) Database root must equal signed checkpoint root
        if len(db_entries) < cp.size:
            return self._record_alert({
                "alert": "DB_SMALLER_THAN_CHECKPOINT",
                "db_size": len(db_entries),
                "cp_size": cp.size,
                "human_explanation": f"Database has only {len(db_entries)} entries, fewer than checkpoint size {cp.size}.",
            })

        tmp = MerkleLog()
        tmp.leaves = hashes[: cp.size]
        computed_root = tmp.root()
        if computed_root != cp.root:
            return self._record_alert({
                "alert": "ROOT_MISMATCH",
                "cp_root": cp.root.hex(),
                "db_root": computed_root.hex(),
                "human_explanation": "Department database Merkle root does not match the signed checkpoint root.",
            })

        # 3) Append-only growth check (handles 0 -> N cleanly — fixes audit bug #2)
        if self.accepted is not None:
            if cp.size < self.accepted.size:
                return self._record_alert({
                    "alert": "CHECKPOINT_SHRANK",
                    "old_size": self.accepted.size,
                    "new_size": cp.size,
                    "human_explanation": f"Log shrank from {self.accepted.size} to {cp.size} entries — deletion/rollback detected.",
                })
            if self.accepted.size > 0:
                proof = tmp.consistency_proof(self.accepted.size, cp.size)
                if not verify_consistency(self.accepted.size, cp.size, self.accepted.root, cp.root, proof):
                    return self._record_alert({
                        "alert": "INCONSISTENT_WITH_PREVIOUS_CHECKPOINT",
                        "old_size": self.accepted.size,
                        "new_size": cp.size,
                        "old_root": self.accepted.root.hex(),
                        "new_root": cp.root.hex(),
                        "human_explanation": "RFC 6962 consistency proof failed — past history was rewritten and re-signed!",
                    })

        # 4) Strict version chain + per-record issuer key verification
        probs = check_version_chain(db_entries[: cp.size], key_registry=self.key_registry)
        if probs:
            return self._record_alert({
                "alert": "VERSION_CHAIN_OR_ISSUER_VIOLATION",
                "index": probs[0][0],
                "problems": probs,
                "human_explanation": f"Entry #{probs[0][0]} violated version/issuer rules: {probs[0][1]}.",
            })

        self.mirror = hashes[: cp.size]
        self.accepted = cp
        return True, {"alert": None, "size": cp.size, "root_hex": cp.root.hex()}
