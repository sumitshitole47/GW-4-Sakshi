"""
Exhaustive RFC 6962/9162 correctness tests + explicit regression tests for all 8 audit bugs.
Run with: pytest tests/test_core.py -v   OR   python tests/test_core.py
"""
import sys
import os
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from core import (
    MerkleLog,
    EMPTY_ROOT,
    Checkpoint,
    KeyRegistry,
    Monitor,
    sha256,
    leaf_hash,
    node_hash,
    verify_inclusion,
    verify_consistency,
    sign_checkpoint,
    verify_checkpoint,
    gossip_compare,
    sign_and_make_entry,
    make_log_entry,
    check_version_chain,
    deterministic_ed25519,
)


def mth_ref(leaves):
    n = len(leaves)
    if n == 0:
        return sha256(b"")
    if n == 1:
        return leaf_hash(leaves[0])
    k = 1
    while k * 2 < n:
        k *= 2
    return node_hash(mth_ref(leaves[:k]), mth_ref(leaves[k:]))


def test_rfc6962_exhaustive_1_to_65():
    checked_roots = checked_inc = checked_con = 0
    for n in range(1, 66):
        data = [f"rec-{i}".encode() for i in range(n)]
        log = MerkleLog()
        for d in data:
            log.append(d)
        assert log.root() == mth_ref(data)
        checked_roots += 1
        for i in range(n):
            p = log.inclusion_proof(i)
            assert verify_inclusion(leaf_hash(data[i]), i, n, p, log.root())
            assert not verify_inclusion(leaf_hash(b"wrong"), i, n, p, log.root())
            if n > 1:
                assert not verify_inclusion(leaf_hash(data[i]), (i + 1) % n, n, p, log.root())
            checked_inc += 1
        for m in range(1, n + 1):
            p = log.consistency_proof(m, n)
            assert verify_consistency(m, n, log.root(m), log.root(n), p)
            assert mth_ref(data[:m]) == log.root(m)
            if m < n:
                assert not verify_consistency(m, n, sha256(b"forged"), log.root(n), p)
            checked_con += 1
    assert checked_roots == 65
    assert checked_inc == 2145
    assert checked_con == 2145


def test_trace_inclusion_path_matches_root():
    log = MerkleLog()
    for i in range(17):
        log.append(f"entry-{i}".encode())
    trace = log.trace_inclusion_path(11)
    assert trace["leaf_index"] == 11
    assert trace["tree_size"] == 17
    assert trace["root_hash"] == log.root().hex()
    assert trace["steps"][-1]["parent_hex"] == log.root().hex()


def test_bug1_negative_index_and_bad_lengths_rejected():
    log = MerkleLog()
    log.append(b"only-one")
    r = log.root()
    # Critical Bug #1: index=-1, size=1, proof=[] previously returned True!
    assert not verify_inclusion(r, -1, 1, [], r)
    assert not verify_inclusion(r, 0, 0, [], r)
    assert not verify_inclusion(b"short", 0, 1, [], r)
    assert not verify_inclusion(r, 0, 1, [], b"short")
    assert not verify_inclusion(r, 0, 1, [b"short"], r)
    assert not verify_consistency(-1, 1, EMPTY_ROOT, r, [])
    assert not verify_consistency(0, 1, sha256(b"not-empty"), r, [])
    assert verify_consistency(0, 1, EMPTY_ROOT, r, [])


def test_bug2_monitor_empty_log_0_to_1_growth():
    reg = KeyRegistry()
    origin = "sakshi.in/mh-revenue"
    reg.generate_and_register(f"LOG:{origin}", "log-k1", created_at=100, seed="log-k1")
    reg.generate_and_register("REV-LAND", "rev-k1", created_at=100, seed="rev-k1")
    _, log_priv = reg.get_active_signing_key(f"LOG:{origin}")
    _, dept_priv = reg.get_active_signing_key("REV-LAND")

    mon = Monitor(origin, reg.log_key_resolver, key_registry=reg)
    empty_log = MerkleLog()
    cp0 = sign_checkpoint(origin, "log-k1", empty_log, log_priv, ts=100)
    ok0, ev0 = mon.audit([], cp0)
    assert ok0, ev0

    e1 = sign_and_make_entry("REV-LAND", "R1", 1, "ISSUED", "aa" * 32, "", 200, "rev-k1", dept_priv)
    log1 = MerkleLog()
    log1.append(e1)
    cp1 = sign_checkpoint(origin, "log-k1", log1, log_priv, ts=200)
    ok1, ev1 = mon.audit([e1], cp1)
    assert ok1, ev1


def test_bug3_monitor_rejects_backdated_checkpoint_timestamp():
    reg = KeyRegistry()
    origin = "sakshi.in/mh-revenue"
    reg.generate_and_register(f"LOG:{origin}", "log-k1", created_at=100, seed="log-k1")
    reg.generate_and_register("REV-LAND", "rev-k1", created_at=100, seed="rev-k1")
    _, log_priv = reg.get_active_signing_key(f"LOG:{origin}")
    _, dept_priv = reg.get_active_signing_key("REV-LAND")

    e1 = sign_and_make_entry("REV-LAND", "R1", 1, "ISSUED", "aa" * 32, "", 200, "rev-k1", dept_priv)
    e2 = sign_and_make_entry("REV-LAND", "R2", 1, "ISSUED", "bb" * 32, "", 300, "rev-k1", dept_priv)
    log1 = MerkleLog(); log1.append(e1)
    log2 = MerkleLog(); log2.append(e1); log2.append(e2)

    mon = Monitor(origin, reg.log_key_resolver, key_registry=reg)
    assert mon.audit([e1], sign_checkpoint(origin, "log-k1", log1, log_priv, ts=5000))[0]
    ok, ev = mon.audit([e1, e2], sign_checkpoint(origin, "log-k1", log2, log_priv, ts=1000))
    assert not ok
    assert ev["alert"] == "CHECKPOINT_TIMESTAMP_BACKDATED"


def test_bug4_gossip_rejects_different_origins():
    k = deterministic_ed25519("k")
    pub = k.public_key()
    l1 = MerkleLog(); l1.append(b"mh")
    l2 = MerkleLog(); l2.append(b"ka")
    cp_mh = sign_checkpoint("sakshi.in/mh-revenue", "k1", l1, k, ts=100)
    cp_ka = sign_checkpoint("sakshi.in/ka-revenue", "k1", l2, k, ts=100)
    status, _ = gossip_compare(cp_mh, cp_ka, pub)
    assert status == "DIFFERENT_ORIGIN"


def test_bug5_checkpoint_newline_injection_and_compact_roundtrip():
    k = deterministic_ed25519("k")
    pub = k.public_key()
    l1 = MerkleLog(); l1.append(b"entry")
    try:
        Checkpoint("sakshi.in/mh\n10", "k1", 1, l1.root(), 100)
        assert False, "Newline in origin must raise ValueError"
    except ValueError:
        pass
    try:
        Checkpoint.from_compact(b"too-short")
        assert False, "Short compact payload must raise ValueError"
    except ValueError:
        pass
    cp = sign_checkpoint("sakshi.in/mh-revenue", "log-k1", l1, k, ts=1767000000)
    qr_str = cp.to_qr_string()
    parsed = Checkpoint.from_qr_string(qr_str)
    assert parsed == cp
    assert verify_checkpoint(parsed, pub)


def test_bug6_version_chain_strict_status_and_timestamp():
    k = deterministic_ed25519("dept")
    bad_v1 = sign_and_make_entry("REV-LAND", "R1", 1, "REVOKED", "aa" * 32, "junk", 500, "k1", k)
    probs1 = check_version_chain([bad_v1])
    assert any("v1 must have status ISSUED" in msg for _, msg in probs1)
    assert any("v1 must have empty prev link" in msg for _, msg in probs1)

    v1 = sign_and_make_entry("REV-LAND", "R2", 1, "ISSUED", "bb" * 32, "", 500, "k1", k)
    v2_backdated = sign_and_make_entry("REV-LAND", "R2", 2, "CORRECTED", "cc" * 32, leaf_hash(v1).hex(), 100, "k1", k)
    probs2 = check_version_chain([v1, v2_backdated])
    assert any("version timestamp backdated" in msg for _, msg in probs2)


def test_bug8_monitor_distinguishes_delete_modify_reorder_insert():
    reg = KeyRegistry()
    origin = "sakshi.in/mh-revenue"
    reg.generate_and_register(f"LOG:{origin}", "log-k1", created_at=100, seed="log-k1")
    reg.generate_and_register("REV-LAND", "rev-k1", created_at=100, seed="rev-k1")
    _, log_priv = reg.get_active_signing_key(f"LOG:{origin}")
    _, dept_priv = reg.get_active_signing_key("REV-LAND")

    entries = [
        sign_and_make_entry("REV-LAND", f"R{i}", 1, "ISSUED", f"{i:064x}", "", 200 + i * 10, "rev-k1", dept_priv)
        for i in range(6)
    ]
    log = MerkleLog()
    for e in entries:
        log.append(e)
    cp = sign_checkpoint(origin, "log-k1", log, log_priv, ts=500)

    def fresh_mon():
        m = Monitor(origin, reg.log_key_resolver, key_registry=reg)
        assert m.audit(entries, cp)[0]
        return m

    # Delete middle record #2
    db_del = list(entries); del db_del[2]
    ok, ev = fresh_mon().audit(db_del, cp)
    assert not ok and ev["alert"] == "RECORD_DELETED" and ev["index"] == 2

    # Reorder #1 and #3
    db_re = list(entries); db_re[1], db_re[3] = db_re[3], db_re[1]
    ok, ev = fresh_mon().audit(db_re, cp)
    assert not ok and ev["alert"] == "RECORD_REORDERED" and ev["index"] == 1

    # Retroactive insert at #2
    forged = sign_and_make_entry("REV-LAND", "FORGED", 1, "ISSUED", "ff" * 32, "", 205, "rev-k1", dept_priv)
    db_ins = list(entries); db_ins.insert(2, forged)
    ok, ev = fresh_mon().audit(db_ins, cp)
    assert not ok and ev["alert"] == "RECORD_INSERTED_RETROACTIVELY" and ev["index"] == 2

    # In-place modify #4
    db_mod = list(entries)
    db_mod[4] = sign_and_make_entry("REV-LAND", "R4", 1, "ISSUED", "ee" * 32, "", 240, "rev-k1", dept_priv)
    ok, ev = fresh_mon().audit(db_mod, cp)
    assert not ok and ev["alert"] == "RECORD_MODIFIED" and ev["index"] == 4


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print(f"PASS  {name}")
    print("ALL CORE & REGRESSION TESTS PASSED!")
