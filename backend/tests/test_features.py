"""
Feature verification tests for all Round 2 differentiators:
  - Issuer Key Rotation & Revocation (historical validity preserved, post-revocation forgery blocked)
  - 256-bit Sparse Merkle Tree (Latest-Version & Non-Revocation Proof)
  - Per-Field Salted Selective Disclosure
  - AES-256-GCM Crypto-Shredding (DPDP erasure-friendly design)
  - Cross-State Federation (Maharashtra <-> Karnataka checkpoint cross-anchoring)
"""
import sys
import os
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from core import (
    MerkleLog,
    KeyRegistry,
    Monitor,
    SparseMerkleTree,
    smt_key,
    smt_value,
    verify_smt_proof,
    generate_field_salts,
    compute_record_commit,
    create_disclosure_bundle,
    verify_disclosure_bundle,
    encrypt_vault_payload,
    decrypt_vault_payload,
    sign_and_make_entry,
    sign_checkpoint,
    leaf_hash,
    anchor_checkpoint_into_peer_log,
    verify_cross_anchor,
)


def test_key_rotation_and_revocation_preserves_history():
    reg = KeyRegistry()
    reg.generate_and_register("REV-LAND", "rev-k1", created_at=1000, seed="rev-k1")
    _, k1_priv = reg.get_active_signing_key("REV-LAND")

    # Record issued at t=1100 using rev-k1
    e_old = sign_and_make_entry("REV-LAND", "7-12/PUNE/001", 1, "ISSUED", "11" * 32, "", 1100, "rev-k1", k1_priv)

    # Rotate & revoke rev-k1 at t=2000 due to compromise
    reg.rotate_key("REV-LAND", "rev-k2", rotated_at=2000, revoke_old=True, reason="Key leaked", seed="rev-k2")
    _, k2_priv = reg.get_active_signing_key("REV-LAND")

    # 1) Historical record issued BEFORE t=2000 STILL VERIFIES!
    origin = "sakshi.in/mh-revenue"
    reg.generate_and_register(f"LOG:{origin}", "log-k1", created_at=1000, seed="log-k1")
    _, log_priv = reg.get_active_signing_key(f"LOG:{origin}")
    e_new = sign_and_make_entry("REV-LAND", "7-12/PUNE/002", 1, "ISSUED", "22" * 32, "", 2100, "rev-k2", k2_priv)

    log = MerkleLog()
    log.append(e_old)
    log.append(e_new)
    cp = sign_checkpoint(origin, "log-k1", log, log_priv, ts=2200)
    mon = Monitor(origin, reg.log_key_resolver, key_registry=reg)
    ok, ev = mon.audit([e_old, e_new], cp)
    assert ok, f"Historical pre-revocation record should still pass: {ev}"

    # 2) Post-revocation forgery signed with compromised rev-k1 at t=2300 MUST FAIL!
    e_forged = sign_and_make_entry("REV-LAND", "7-12/PUNE/FAKE", 1, "ISSUED", "33" * 32, "", 2300, "rev-k1", k1_priv)
    log.append(e_forged)
    cp_bad = sign_checkpoint(origin, "log-k1", log, log_priv, ts=2400)
    ok_bad, ev_bad = mon.audit([e_old, e_new, e_forged], cp_bad)
    assert not ok_bad
    assert ev_bad["alert"] == "VERSION_CHAIN_OR_ISSUER_VIOLATION"
    assert "KEY_REVOKED_BEFORE_ISSUANCE" in ev_bad["human_explanation"]


def test_smt_latest_version_and_revocation_proof():
    smt = SparseMerkleTree()
    k_land = smt_key("REV-LAND", "7-12/PUNE/0042")
    k_other = smt_key("RTI-REPLY", "RTI/MH/2026/0913")

    # Non-membership proof before issuance
    p_empty = smt.get_proof(k_land)
    assert verify_smt_proof(smt.root(), k_land, None, p_empty)

    # Issue v1
    v1_val = smt_value(1, "ISSUED", "aa" * 32)
    smt.update(k_land, v1_val)
    smt.update(k_other, smt_value(1, "ISSUED", "bb" * 32))
    root_v1 = smt.root()
    p_v1 = smt.get_proof(k_land)
    assert verify_smt_proof(root_v1, k_land, v1_val, p_v1)

    # Update to v2 (CORRECTED) then v3 (REVOKED)
    v2_val = smt_value(2, "CORRECTED", "cc" * 32)
    smt.update(k_land, v2_val)
    v3_val = smt_value(3, "REVOKED", "dd" * 32)
    smt.update(k_land, v3_val)
    root_latest = smt.root()

    # Latest proof proves v3 REVOKED
    p_latest = smt.get_proof(k_land)
    assert verify_smt_proof(root_latest, k_land, v3_val, p_latest)
    # Presenting old genuine v1 against latest SMT root MUST FAIL!
    assert not verify_smt_proof(root_latest, k_land, v1_val, p_latest)
    assert not verify_smt_proof(root_latest, k_land, v2_val, p_latest)
    # Unrelated record still verifies cleanly
    assert verify_smt_proof(root_latest, k_other, smt_value(1, "ISSUED", "bb" * 32), smt.get_proof(k_other))


def test_selective_disclosure_and_crypto_shredding():
    fields = {
        "owner_name": "Aarav Deshmukh (Synthetic)",
        "survey_no": "42/1B",
        "area_guntha": "14.5",
        "district": "Pune",
        "village": "Haveli",
    }
    salts = generate_field_salts(fields)
    commit, _ = compute_record_commit(fields, salts)

    # Citizen reveals ONLY survey_no and district (keeps owner_name, area, village hidden!)
    bundle = create_disclosure_bundle(fields, salts, reveal_keys=["survey_no", "district"])
    assert "owner_name" not in bundle["revealed"]
    assert "owner_name" in bundle["hidden_commits"]
    ok, _ = verify_disclosure_bundle(bundle, commit)
    assert ok

    # Tampering with revealed field breaks proof
    tampered = {
        "revealed": {
            "survey_no": {"value": "99/9Z", "salt": salts["survey_no"]},
            "district": {"value": "Pune", "salt": salts["district"]},
        },
        "hidden_commits": dict(bundle["hidden_commits"]),
    }
    ok_bad, _ = verify_disclosure_bundle(tampered, commit)
    assert not ok_bad

    # Crypto-shredding: encrypt PII + salts with per-record DEK, verify decrypt, then shred DEK
    dek, nonce, ct = encrypt_vault_payload({"fields": fields, "salts": salts})
    recovered = decrypt_vault_payload(dek, nonce, ct)
    assert recovered["fields"]["owner_name"] == "Aarav Deshmukh (Synthetic)"
    # Shred key -> PII permanently unreadable, while public log commit remains valid
    assert decrypt_vault_payload(None, nonce, ct) is None


def test_cross_state_federation_mh_and_ka():
    reg = KeyRegistry()
    mh_origin = "sakshi.in/mh-revenue"
    ka_origin = "sakshi.in/ka-revenue"
    reg.generate_and_register(f"LOG:{mh_origin}", "mh-log-k1", created_at=100, seed="mh-log")
    reg.generate_and_register(f"LOG:{ka_origin}", "ka-log-k1", created_at=100, seed="ka-log")
    reg.generate_and_register("REV-LAND", "mh-rev-k1", created_at=100, seed="mh-rev")
    reg.generate_and_register("KA-BHOOMI", "ka-rev-k1", created_at=100, seed="ka-rev")

    _, mh_log_priv = reg.get_active_signing_key(f"LOG:{mh_origin}")
    _, ka_log_priv = reg.get_active_signing_key(f"LOG:{ka_origin}")
    _, mh_dept_priv = reg.get_active_signing_key("REV-LAND")
    _, ka_dept_priv = reg.get_active_signing_key("KA-BHOOMI")

    mh_log, mh_entries = MerkleLog(), []
    ka_log, ka_entries = MerkleLog(), []

    e_mh = sign_and_make_entry("REV-LAND", "7-12/PUNE/0042", 1, "ISSUED", "aa" * 32, "", 200, "mh-rev-k1", mh_dept_priv)
    mh_log.append(e_mh); mh_entries.append(e_mh)
    e_ka = sign_and_make_entry("KA-BHOOMI", "RTC/BLR/1001", 1, "ISSUED", "bb" * 32, "", 210, "ka-rev-k1", ka_dept_priv)
    ka_log.append(e_ka); ka_entries.append(e_ka)

    cp_mh = sign_checkpoint(mh_origin, "mh-log-k1", mh_log, mh_log_priv, ts=250)

    # Karnataka anchors Maharashtra's checkpoint
    anchor_info = anchor_checkpoint_into_peer_log(
        source_cp=cp_mh,
        target_origin=ka_origin,
        target_log=ka_log,
        target_entries=ka_entries,
        anchored_at=260,
        target_operator_kid="ka-log-k1",
        target_operator_priv=ka_log_priv,
    )
    cp_ka = sign_checkpoint(ka_origin, "ka-log-k1", ka_log, ka_log_priv, ts=270)
    proof = ka_log.inclusion_proof(anchor_info["anchor_index"])

    ok, msg = verify_cross_anchor(
        source_cp=cp_mh,
        anchor_entry_bytes=anchor_info["entry_bytes"],
        anchor_index=anchor_info["anchor_index"],
        target_cp=cp_ka,
        target_inclusion_proof=proof,
        source_resolver=reg.log_key_resolver,
        target_resolver=reg.log_key_resolver,
    )
    assert ok, msg

    # Ensure Karnataka Monitor still passes with the FEDERATION_ANCHOR inside ka_entries
    ka_mon = Monitor(ka_origin, reg.log_key_resolver, key_registry=reg)
    ok_mon, ev_mon = ka_mon.audit(ka_entries, cp_ka)
    assert ok_mon, ev_mon


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print(f"PASS  {name}")
    print("ALL ROUND 2 FEATURE TESTS PASSED!")
