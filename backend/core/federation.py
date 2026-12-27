"""
Cross-State Federation (Bonus Feature):
Two independent state transparency logs (e.g., Maharashtra & Karnataka)
cross-anchor each other's signed checkpoints as immutable FEDERATION_ANCHOR entries.
"""
from __future__ import annotations

import json
from typing import Dict, Sequence, Tuple

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from .checkpoints import Checkpoint, KeyResolver, verify_checkpoint
from .merkle import MerkleLog, leaf_hash, verify_inclusion
from .records import canonical_json


def create_federation_anchor_entry(
    source_cp: Checkpoint,
    target_origin: str,
    anchored_at: int,
    target_operator_kid: str,
    target_operator_priv: Ed25519PrivateKey,
) -> bytes:
    """Create a canonical FEDERATION_ANCHOR log entry committing source_cp into target log."""
    payload = canonical_json({
        "anchored_at": anchored_at,
        "source_key_id": source_cp.key_id,
        "source_origin": source_cp.origin,
        "source_root_hex": source_cp.root.hex(),
        "source_sig_hex": source_cp.sig.hex(),
        "source_size": source_cp.size,
        "source_ts": source_cp.ts,
        "status": "FEDERATION_ANCHOR",
        "target_kid": target_operator_kid,
        "target_origin": target_origin,
    })
    sig_hex = target_operator_priv.sign(payload).hex()
    entry_obj = json.loads(payload.decode("utf-8"))
    entry_obj["target_sig_hex"] = sig_hex
    return canonical_json(entry_obj)


def anchor_checkpoint_into_peer_log(
    source_cp: Checkpoint,
    target_origin: str,
    target_log: MerkleLog,
    target_entries: list,
    anchored_at: int,
    target_operator_kid: str,
    target_operator_priv: Ed25519PrivateKey,
) -> Dict:
    entry = create_federation_anchor_entry(
        source_cp, target_origin, anchored_at, target_operator_kid, target_operator_priv
    )
    idx = target_log.append(entry)
    target_entries.append(entry)
    return {
        "anchor_index": idx,
        "anchor_leaf_hex": leaf_hash(entry).hex(),
        "entry_bytes": entry,
        "source_origin": source_cp.origin,
        "source_size": source_cp.size,
        "source_root_hex": source_cp.root.hex(),
        "target_origin": target_origin,
        "anchored_at": anchored_at,
    }


def verify_cross_anchor(
    source_cp: Checkpoint,
    anchor_entry_bytes: bytes,
    anchor_index: int,
    target_cp: Checkpoint,
    target_inclusion_proof: Sequence[bytes],
    source_resolver: KeyResolver,
    target_resolver: KeyResolver,
) -> Tuple[bool, str]:
    """Cryptographically prove that State A's valid checkpoint is anchored inside State B's valid log."""
    if not verify_checkpoint(source_cp, source_resolver):
        return False, "Source state checkpoint signature invalid"
    if not verify_checkpoint(target_cp, target_resolver):
        return False, "Target state checkpoint signature invalid"
    try:
        e = json.loads(anchor_entry_bytes.decode("utf-8"))
    except Exception:
        return False, "Malformed anchor entry JSON"

    if e.get("status") != "FEDERATION_ANCHOR":
        return False, "Entry is not a FEDERATION_ANCHOR"
    if (
        e.get("source_origin") != source_cp.origin
        or e.get("source_size") != source_cp.size
        or e.get("source_root_hex") != source_cp.root.hex()
        or e.get("source_sig_hex") != source_cp.sig.hex()
    ):
        return False, "Anchor entry payload does not match source checkpoint"

    if not verify_inclusion(
        leaf_hash(anchor_entry_bytes),
        anchor_index,
        target_cp.size,
        target_inclusion_proof,
        target_cp.root,
    ):
        return False, "Anchor entry inclusion proof inside peer state log failed"

    return (
        True,
        f"Cross-state proof valid: '{source_cp.origin}' (size {source_cp.size}) is anchored at index #{anchor_index} in '{target_cp.origin}'",
    )
