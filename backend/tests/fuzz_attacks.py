"""
SAKSHI Hardened Attack Fuzzer (16 Attack Classes + Naive Signed-DB Baseline Comparison).
Uses Hypothesis when installed, with a deterministic pure-Python fallback for minimal sandboxes.
Run: python tests/fuzz_attacks.py
"""
import collections
import hashlib
import json
import os
import random
import sys
import time

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

try:
    from hypothesis import HealthCheck, given, settings, strategies as st
    HAS_HYPOTHESIS = True
except ImportError:
    HAS_HYPOTHESIS = False

from core import (
    MerkleLog,
    KeyRegistry,
    Monitor,
    sign_checkpoint,
    verify_checkpoint,
    verify_inclusion,
    gossip_compare,
    sign_and_make_entry,
    leaf_hash,
    deterministic_ed25519,
)

ORIGIN = "sakshi.in/mh-revenue"
DEPTS = ["REV-LAND", "MUN-CERT", "RTI-REPLY"]
T0 = 1_767_000_000

ATTACKS = [
    "backdate_entry",
    "replace_commit",
    "delete_one",
    "truncate_tail",
    "reorder_two",
    "insert_retroactive",
    "resurrect_after_revoke",
    "reissue_v1",
    "broken_link",
    "backdate_v2_before_v1",
    "backdate_checkpoint_ts",
    "forged_log_key_checkpoint",
    "post_revocation_dept_forgery",
    "forge_unlogged_record",
    "split_view_same_size",
    "split_view_rewritten_history",
]


def setup_world(n: int, seed: int):
    rng = random.Random(seed)
    reg = KeyRegistry()
    reg.generate_and_register(f"LOG:{ORIGIN}", "log-k1", created_at=T0 - 1000, seed=f"log-{seed}")
    for d in DEPTS:
        reg.generate_and_register(d, f"{d.lower()}-k1", created_at=T0 - 1000, seed=f"{d}-{seed}")

    entries, state, rid_no = [], {}, 0
    while len(entries) < n:
        t = T0 + len(entries) * 37
        live = [k for k, v in state.items() if v[2] != "REVOKED"]
        r = rng.random()
        if live and r < 0.15:
            k = rng.choice(live)
            lh, v, _ = state[k]
            kid, dpriv = reg.get_active_signing_key(k[0])
            e = sign_and_make_entry(
                k[0], k[1], v + 1, "CORRECTED",
                hashlib.sha256(rng.randbytes(16)).hexdigest(), lh, t, kid, dpriv
            )
            state[k] = (leaf_hash(e).hex(), v + 1, "CORRECTED")
        elif live and r < 0.20:
            k = rng.choice(live)
            lh, v, _ = state[k]
            kid, dpriv = reg.get_active_signing_key(k[0])
            e = sign_and_make_entry(
                k[0], k[1], v + 1, "REVOKED",
                hashlib.sha256(f"rev:{k[1]}".encode()).hexdigest(), lh, t, kid, dpriv
            )
            state[k] = (leaf_hash(e).hex(), v + 1, "REVOKED")
        else:
            d = rng.choice(DEPTS)
            k = (d, f"{d[:3]}-{rid_no:06d}")
            rid_no += 1
            kid, dpriv = reg.get_active_signing_key(d)
            e = sign_and_make_entry(
                k[0], k[1], 1, "ISSUED",
                hashlib.sha256(rng.randbytes(16)).hexdigest(), "", t, kid, dpriv
            )
            state[k] = (leaf_hash(e).hex(), 1, "ISSUED")
        entries.append(e)

    if not any(v[2] == "REVOKED" for v in state.values()):
        k = next(iter(state))
        lh, v, _ = state[k]
        kid, dpriv = reg.get_active_signing_key(k[0])
        entries.append(sign_and_make_entry(
            k[0], k[1], v + 1, "REVOKED",
            hashlib.sha256(f"rev:{k[1]}".encode()).hexdigest(), lh, T0 + len(entries) * 37, kid, dpriv
        ))
    return rng, reg, entries


def log_of(entries):
    lg = MerkleLog()
    for e in entries:
        lg.append(e)
    return lg


def last_state(entries):
    st_ = {}
    for raw in entries:
        e = json.loads(raw.decode("utf-8"))
        st_[(e["dept"], e["rid"])] = (leaf_hash(raw).hex(), e["v"], e["status"], e["at"])
    return st_


def edit_json(raw: bytes, **kw) -> bytes:
    d = json.loads(raw.decode("utf-8"))
    d.update(kw)
    return json.dumps(d, sort_keys=True, separators=(",", ":")).encode("utf-8")


class NaiveChecker:
    """Baseline portal checker: verifies only current checkpoint sig + current DB root (no mirror/consistency/chain)."""
    def __init__(self, origin, resolver, key_registry=None):
        self.origin = origin
        self.resolver = resolver
        self.accepted = None

    def audit(self, db_entries, cp):
        if not verify_checkpoint(cp, self.resolver):
            return False, {"alert": "BAD_SIG"}
        tmp = MerkleLog()
        tmp.leaves = [leaf_hash(r) for r in db_entries[: cp.size]]
        if len(db_entries) < cp.size or tmp.root() != cp.root:
            return False, {"alert": "ROOT_MISMATCH"}
        return True, {"alert": None}


def run_attack(kind: str, n: int, resign: bool, mon_kind: str, seed: int, monitor_cls=Monitor):
    rng, reg, entries = setup_world(n, seed)
    n = len(entries)
    log_kid, log_priv = reg.get_active_signing_key(f"LOG:{ORIGIN}")
    log = log_of(entries)
    t_cp0 = T0 + n * 37 + 100
    cp0 = sign_checkpoint(ORIGIN, log_kid, log, log_priv, ts=t_cp0)

    mon = monitor_cls(ORIGIN, reg.log_key_resolver, key_registry=reg)
    if mon_kind == "mirror":
        ok, ev = mon.audit(entries, cp0)
        assert ok, f"False alarm on honest baseline: {ev}"
    else:
        mon.accepted = cp0

    db = list(entries)
    cp_used = cp0

    if kind in ("backdate_entry", "replace_commit", "delete_one", "truncate_tail", "reorder_two", "insert_retroactive"):
        i = rng.randrange(n)
        if kind == "backdate_entry":
            old_at = json.loads(db[i])["at"]
            db[i] = edit_json(db[i], at=old_at - rng.randint(1, 50_000))
        elif kind == "replace_commit":
            db[i] = edit_json(db[i], commit=hashlib.sha256(rng.randbytes(8)).hexdigest())
        elif kind == "delete_one":
            del db[i]
        elif kind == "truncate_tail":
            del db[n - rng.randint(1, max(1, n // 2)) :]
        elif kind == "reorder_two":
            j = (i + rng.randint(1, n - 1)) % n
            db[i], db[j] = db[j], db[i]
        elif kind == "insert_retroactive":
            kid, dpriv = reg.get_active_signing_key("REV-LAND")
            forged = sign_and_make_entry("REV-LAND", "FORGED-1", 1, "ISSUED", "00" * 32, "", T0 + 5, kid, dpriv)
            db.insert(i, forged)
        if resign:
            cp_used = sign_checkpoint(ORIGIN, log_kid, log_of(db), log_priv, ts=t_cp0 + 1000)
        ok, ev = mon.audit(db, cp_used)
        return (not ok), ev

    if kind in ("resurrect_after_revoke", "reissue_v1", "broken_link", "backdate_v2_before_v1"):
        st_ = last_state(entries)
        if kind == "resurrect_after_revoke":
            k, (lh, v, _, prev_at) = rng.choice([(k, s) for k, s in st_.items() if s[2] == "REVOKED"])
            kid, dpriv = reg.get_active_signing_key(k[0])
            db.append(sign_and_make_entry(k[0], k[1], v + 1, "CORRECTED", "11" * 32, lh, prev_at + 100, kid, dpriv))
        elif kind == "reissue_v1":
            k = rng.choice(list(st_))
            kid, dpriv = reg.get_active_signing_key(k[0])
            db.append(sign_and_make_entry(k[0], k[1], 1, "ISSUED", "22" * 32, "", t_cp0 + 50, kid, dpriv))
        elif kind == "broken_link":
            k, (lh, v, _, prev_at) = rng.choice([(k, s) for k, s in st_.items() if s[2] != "REVOKED"])
            kid, dpriv = reg.get_active_signing_key(k[0])
            db.append(sign_and_make_entry(k[0], k[1], v + 1, "CORRECTED", "33" * 32, "ab" * 32, prev_at + 100, kid, dpriv))
        else:
            k, (lh, v, _, prev_at) = rng.choice([(k, s) for k, s in st_.items() if s[2] != "REVOKED"])
            kid, dpriv = reg.get_active_signing_key(k[0])
            db.append(sign_and_make_entry(k[0], k[1], v + 1, "CORRECTED", "34" * 32, lh, prev_at - 10, kid, dpriv))
        cp_used = sign_checkpoint(ORIGIN, log_kid, log_of(db), log_priv, ts=t_cp0 + 1000)
        ok, ev = mon.audit(db, cp_used)
        return (not ok), ev

    if kind == "backdate_checkpoint_ts":
        kid, dpriv = reg.get_active_signing_key("REV-LAND")
        db.append(sign_and_make_entry("REV-LAND", "NEW-1", 1, "ISSUED", "77" * 32, "", t_cp0 + 10, kid, dpriv))
        cp_used = sign_checkpoint(ORIGIN, log_kid, log_of(db), log_priv, ts=t_cp0 - 50)
        ok, ev = mon.audit(db, cp_used)
        return (not ok), ev

    if kind == "forged_log_key_checkpoint":
        evil = deterministic_ed25519(f"evil-{seed}")
        kid, dpriv = reg.get_active_signing_key("MUN-CERT")
        db.append(sign_and_make_entry("MUN-CERT", "EVIL-1", 1, "ISSUED", "44" * 32, "", t_cp0 + 10, kid, dpriv))
        cp_used = sign_checkpoint(ORIGIN, log_kid, log_of(db), evil, ts=t_cp0 + 500)
        ok, ev = mon.audit(db, cp_used)
        return (not ok), ev

    if kind == "post_revocation_dept_forgery":
        old_kid, old_priv = reg.get_active_signing_key("REV-LAND")
        reg.rotate_key("REV-LAND", "rev-land-k2", rotated_at=t_cp0 + 10, revoke_old=True, reason="Compromised")
        forged = sign_and_make_entry("REV-LAND", "POST-REV-FAKE", 1, "ISSUED", "88" * 32, "", t_cp0 + 50, old_kid, old_priv)
        db.append(forged)
        cp_used = sign_checkpoint(ORIGIN, log_kid, log_of(db), log_priv, ts=t_cp0 + 200)
        ok, ev = mon.audit(db, cp_used)
        return (not ok), ev

    if kind == "forge_unlogged_record":
        kid, dpriv = reg.get_active_signing_key("REV-LAND")
        forged = sign_and_make_entry("REV-LAND", "NEVER-LOGGED", 1, "ISSUED", "55" * 32, "", t_cp0 + 5, kid, dpriv)
        lh = leaf_hash(forged)
        tries = [
            (rng.randrange(n), log.inclusion_proof(rng.randrange(n))),
            (rng.randrange(n), [rng.randbytes(32) for _ in range(rng.randint(1, 12))]),
            (-1, []),
            (n, log.inclusion_proof(rng.randrange(n))),
        ]
        passed = [verify_inclusion(lh, idx, cp0.size, p, cp0.root) for idx, p in tries]
        return (not any(passed)), {"alert": "NO_VALID_INCLUSION_PROOF"}

    if kind == "split_view_same_size":
        alt = list(entries)
        i = rng.randrange(n)
        alt[i] = edit_json(alt[i], commit=hashlib.sha256(b"alt" + rng.randbytes(4)).hexdigest())
        cp_alt = sign_checkpoint(ORIGIN, log_kid, log_of(alt), log_priv, ts=t_cp0)
        verdict, why = gossip_compare(cp0, cp_alt, reg.log_key_resolver)
        return verdict == "FORK", {"alert": verdict, "why": why}

    if kind == "split_view_rewritten_history":
        alt = list(entries)
        i = rng.randrange(n)
        alt[i] = edit_json(alt[i], at=json.loads(alt[i])["at"] - rng.randint(1, 10_000))
        kid, dpriv = reg.get_active_signing_key("REV-LAND")
        for j in range(rng.randint(1, 10)):
            alt.append(sign_and_make_entry("REV-LAND", f"X-{j}", 1, "ISSUED", "66" * 32, "", t_cp0 + 20 + j, kid, dpriv))
        alog = log_of(alt)
        cp_alt = sign_checkpoint(ORIGIN, log_kid, alog, log_priv, ts=t_cp0 + 500)
        proof = alog.consistency_proof(cp0.size, cp_alt.size)
        verdict, why = gossip_compare(cp0, cp_alt, reg.log_key_resolver, proof)
        return verdict == "FORK", {"alert": verdict, "why": why}

    raise ValueError(f"Unknown attack {kind}")


def run_honest(n: int, k: int, seed: int) -> bool:
    rng, reg, full = setup_world(n + k, seed)
    log_kid, log_priv = reg.get_active_signing_key(f"LOG:{ORIGIN}")
    log_a, log_b = log_of(full[:n]), log_of(full)
    t1 = T0 + n * 37 + 100
    t2 = T0 + (n + k) * 37 + 200
    cp1 = sign_checkpoint(ORIGIN, log_kid, log_a, log_priv, ts=t1)
    cp2 = sign_checkpoint(ORIGIN, log_kid, log_b, log_priv, ts=t2)
    mon = Monitor(ORIGIN, reg.log_key_resolver, key_registry=reg)
    r1 = mon.audit(full[:n], cp1)[0]
    r2 = mon.audit(full, cp2)[0]
    r3 = mon.audit(full, cp2)[0]
    proof = log_b.consistency_proof(n, len(full))
    g1 = gossip_compare(cp1, cp2, reg.log_key_resolver, proof)[0]
    g2 = gossip_compare(cp2, cp2, reg.log_key_resolver)[0]
    i = rng.randrange(len(full))
    inc = verify_inclusion(leaf_hash(full[i]), i, len(full), log_b.inclusion_proof(i), cp2.root)
    return r1 and r2 and r3 and g1 == "OK" and g2 == "OK" and inc


def run_suite(attack_trials: int = 1600, honest_trials: int = 400):
    t0 = time.time()
    stats = collections.Counter()
    naive_caught = 0
    naive_total = 0

    if HAS_HYPOTHESIS:
        @settings(max_examples=attack_trials, deadline=None, database=None, derandomize=True,
                  suppress_health_check=list(HealthCheck))
        @given(
            kind=st.sampled_from(ATTACKS),
            n=st.integers(min_value=12, max_value=120),
            resign=st.booleans(),
            mon_kind=st.sampled_from(["mirror", "checkpoint_only"]),
            seed=st.integers(min_value=0, max_value=2**31 - 1),
        )
        def _atk(kind, n, resign, mon_kind, seed):
            det, _ = run_attack(kind, n, resign, mon_kind, seed)
            stats["attack_trials"] += 1
            stats[f"t:{kind}"] += 1
            if det:
                stats["attack_detected"] += 1
                stats[f"c:{kind}"] += 1
            assert det, f"MISSED {kind}"

        @settings(max_examples=honest_trials, deadline=None, database=None, derandomize=True,
                  suppress_health_check=list(HealthCheck))
        @given(
            n=st.integers(min_value=12, max_value=120),
            k=st.integers(min_value=1, max_value=30),
            seed=st.integers(min_value=0, max_value=2**31 - 1),
        )
        def _hon(n, k, seed):
            ok = run_honest(n, k, seed)
            stats["honest_trials"] += 1
            if not ok:
                stats["false_alarms"] += 1
            assert ok, "FALSE ALARM"

        _atk()
        _hon()
    else:
        rng = random.Random(42)
        for idx in range(attack_trials):
            kind = ATTACKS[idx % len(ATTACKS)]
            n = rng.randint(12, 80)
            resign = rng.random() < 0.5
            mon_kind = rng.choice(["mirror", "checkpoint_only"])
            seed = rng.randrange(2**31)
            det, _ = run_attack(kind, n, resign, mon_kind, seed)
            stats["attack_trials"] += 1
            stats[f"t:{kind}"] += 1
            if det:
                stats["attack_detected"] += 1
                stats[f"c:{kind}"] += 1
            assert det, f"MISSED {kind} seed={seed}"

        for idx in range(honest_trials):
            ok = run_honest(rng.randint(12, 80), rng.randint(1, 25), rng.randrange(2**31))
            stats["honest_trials"] += 1
            if not ok:
                stats["false_alarms"] += 1
            assert ok, "FALSE ALARM"

    # Naive baseline comparison over monitor-level attacks
    monitor_attacks = [k for k in ATTACKS if k not in ("forge_unlogged_record", "split_view_same_size", "split_view_rewritten_history")]
    nrng = random.Random(7)
    for _ in range(400):
        k = nrng.choice(monitor_attacks)
        det, _ = run_attack(k, nrng.randint(12, 60), nrng.random() < 0.5, "mirror", nrng.randrange(2**31), monitor_cls=NaiveChecker)
        naive_total += 1
        naive_caught += int(det)

    elapsed = round(time.time() - t0, 2)
    return {
        "engine": "Hypothesis" if HAS_HYPOTHESIS else "DeterministicFallback",
        "attack_classes": len(ATTACKS),
        "attack_trials": stats["attack_trials"],
        "attack_detected": stats["attack_detected"],
        "missed": stats["attack_trials"] - stats["attack_detected"],
        "honest_trials": stats["honest_trials"],
        "false_alarms": stats["false_alarms"],
        "naive_baseline_pct": round(100.0 * naive_caught / max(1, naive_total), 1),
        "per_class": {k: [stats[f"c:{k}"], stats[f"t:{k}"]] for k in ATTACKS},
        "seconds": elapsed,
    }


if __name__ == "__main__":
    res = run_suite(attack_trials=1600, honest_trials=400)
    print(f"SAKSHI Hardened Fuzzer ({res['engine']}) — {res['attack_classes']} Attack Classes")
    for k, (c, t) in res["per_class"].items():
        print(f"  {k:32s} {c:4d} / {t:4d}")
    print("-" * 55)
    print(f"Sakshi Detected : {res['attack_detected']}/{res['attack_trials']} (Missed: {res['missed']})")
    print(f"Honest Runs     : {res['honest_trials']} (False Alarms: {res['false_alarms']})")
    print(f"Naive Baseline  : {res['naive_baseline_pct']}% caught on same monitor attacks")
    print(f"Wall Time       : {res['seconds']}s")
