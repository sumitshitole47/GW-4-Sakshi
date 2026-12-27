"""
SAKSHI Scale Benchmark (1,000 -> 1,00,000 records).
Run: python tests/bench.py
"""
import os
import random
import statistics
import sys
import time

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from core import (
    MerkleLog,
    sign_checkpoint,
    verify_checkpoint,
    verify_inclusion,
    verify_consistency,
    leaf_hash,
    deterministic_ed25519,
)

ORIGIN = "sakshi.in/mh-revenue"
pc = time.perf_counter


def synth_entry(i: int) -> bytes:
    return (
        b'{"at":%d,"commit":"%064x","dept":"REV-LAND","isig":"","kid":"rev-k1","prev":"","rid":"REV-%07d","status":"ISSUED","v":1}'
        % (1_767_000_000 + i * 37, (i * 2654435761) % (1 << 256), i)
    )


def run_benchmark(n: int = 100_000, probes: int = 500):
    key = deterministic_ed25519(f"bench-{n}")
    pub = key.public_key()
    log = MerkleLog()

    t = pc()
    for i in range(n):
        log.append(synth_entry(i))
    t_append = pc() - t

    t = pc()
    root = log.root()
    t_root = pc() - t

    t = pc()
    cp = sign_checkpoint(ORIGIN, "log-k1", log, key)
    t_sign = pc() - t

    rng = random.Random(1)
    idxs = [rng.randrange(n) for _ in range(probes)]
    t = pc()
    proofs = [log.inclusion_proof(i) for i in idxs]
    t_gen_avg = (pc() - t) / probes

    lat_ms = []
    for i, p in zip(idxs, proofs):
        t = pc()
        ok = verify_checkpoint(cp, pub) and verify_inclusion(leaf_hash(synth_entry(i)), i, n, p, cp.root)
        lat_ms.append((pc() - t) * 1000.0)
        assert ok
    lat_ms.sort()

    m = max(1, n // 2)
    cproof = log.consistency_proof(m, n)
    t = pc()
    assert verify_consistency(m, n, log.root(m), root, cproof)
    t_cver_ms = (pc() - t) * 1000.0

    return {
        "records": n,
        "build_total_s": round(t_append + t_root, 3),
        "sign_checkpoint_ms": round(t_sign * 1000.0, 3),
        "proof_gen_avg_ms": round(t_gen_avg * 1000.0, 4),
        "verify_avg_ms": round(statistics.mean(lat_ms), 4),
        "verify_p99_ms": round(lat_ms[int(0.99 * len(lat_ms)) - 1], 4),
        "verify_max_ms": round(lat_ms[-1], 4),
        "proof_hashes": len(proofs[0]),
        "proof_bytes": len(proofs[0]) * 32,
        "consistency_hashes": len(cproof),
        "consistency_verify_ms": round(t_cver_ms, 4),
        "checkpoint_bytes": len(cp.to_compact()),
        "qr_payload_chars": len(cp.to_qr_string()),
        "target_ms": 2000.0,
        "passed_under_2s": lat_ms[-1] < 2000.0,
    }


if __name__ == "__main__":
    for size in [1_000, 10_000, 100_000]:
        r = run_benchmark(size, probes=500)
        print(
            f"{r['records']:>7,} records | build {r['build_total_s']:5.2f}s | "
            f"verify avg {r['verify_avg_ms']:.3f}ms p99 {r['verify_p99_ms']:.3f}ms max {r['verify_max_ms']:.3f}ms | "
            f"proof {r['proof_hashes']}h ({r['proof_bytes']}B) | QR {r['qr_payload_chars']} chars | <2s: {r['passed_under_2s']}"
        )
