# SAKSHI (साक्षी) — Citizen-Witnessed National Transparency Log

**Team Think Sync** | JSPM's Rajarshi Shahu College of Engineering, Pune  
**GDG DIT × INCURSION 2027** | Track: **Glass Wall — GW-4 (Bharat Trust Log)**

---

## 1. The Problem & Our Twist

Centralized government databases and static QR codes share the same fatal flaw: **blind server trust**. If a rogue clerk, contractor, or compromised admin edits a 7/12 land extract, deletes an RTI reply, backdates a tender, or serves two different versions of a certificate to two different people (*split-view*), a plain database signature or static QR code stays green.

**SAKSHI removes blind server trust** using three verifiable layers:
1. **RFC 6962/9162 Append-Only Merkle Log:** Every issuance, correction (`v2+`), and revocation commits only a salted SHA-256 hash (`0 bytes` of PII) to a public transparency log signed by an Ed25519 checkpoint (~192-char QR payload).
2. **Independent Monitor (Outside Trust Boundary):** Maintains its own leaf mirror and accepted checkpoint, automatically flagging modification, deletion, reordering, backdating, broken version chains, and post-revocation key forgery.
3. **Offline Browser Verification & Phone-to-Phone QR-Gossip:** Citizens verify inclusion proofs directly in the browser (`Web Crypto SHA-256` + `@noble/ed25519`) with the backend turned off, and compare signed checkpoint QRs across devices to prove split-view forks offline.

---

## 2. GW-4 Must-Show Demo & Bonus Feature Map

| Requirement / Bonus Feature | What Judges See | Exact UI Tab |
| --- | --- | --- |
| Overview, Trust Story & Quick Jump | Problem framing, interactive proof flow, and live log status | `Showcase` |
| **Must-Show:** Issue `v1`, Correct `v2`, Revoke `v3` | Append-only version chain; historical versions never overwritten | `Office` |
| **Must-Show:** Citizen Proof Verification & Printable Extract | Interactive SVG Merkle path, Selective Disclosure bundles, A4 printable extract with QR | `Verify` |
| **Bonus 1:** 1,00,000-Record `< 2s` Benchmark | Live RFC 6962 build, proof generation, avg/p99/max verify latency, and proof byte sizes | `Attack Lab` |
| **Bonus 2:** Split-View Fork Detection (QR-Gossip) | Two-phone offline witness comparator + camera/paste QR scanner proving conflicting signed roots | `QR Gossip` |
| **Bonus 3:** Issuer Key Rotation & Revocation | Separate Log vs Dept Ed25519 keys; revoking a key preserves valid historical pre-revocation signatures while blocking post-revocation forgery | `Office` & `Attack Lab` |
| **Bonus 4:** Offline QR + EN/HI/MR + MH↔KA Federation | Pure-browser offline verification (works with API killed), English / हिन्दी / मराठी switcher, and Maharashtra (`sakshi.in/mh-revenue`) ↔ Karnataka (`sakshi.in/ka-revenue`) cross-state checkpoint anchoring | `Verify`, `QR Gossip` & `Watchdog` |
| **Extra:** 256-bit SMT Latest-Version Map | Cryptographic proof that a presented record is the **latest version** and **not revoked** | `Verify` |
| **Extra:** DPDP Crypto-Shredding | Deletes per-record AES-256-GCM DEK in `dept_vault`; PII becomes unreadable while the public Merkle commitment remains valid | `Office` & `Verify` |
| **Extra:** Per-Record Holder Capability Token (`?h=`) | Anonymous lookups verify RFC 6962 proof, SMT freshness, and `field_hashes` with zero plaintext PII; encrypted vault fields unlock only with the citizen's QR token or authorized officer | `Verify` & `Office` |
| **Extra:** Hash-Locked Geo-Tagged Photo Evidence | Optional camera/upload photo compressed client-side, SHA-256 hash-locked inside the Merkle commitment, encrypted in `dept_vault` (DPDP-shreddable) | `Office` & `Verify` |
| **Extra:** Independent External Watchdog (`watchdog/`) | Separate zero-shared-infrastructure FastAPI microservice auditing checkpoints, monotonic growth, RFC 6962 consistency proofs, and pinned/TOFU keys | `Watchdog` & `render.yaml` |
| **Extra:** Frontend Trust-Anchor Pinning & Offline SW | Build-pinned (`NEXT_PUBLIC_PINNED_LOG_KEYS`) or browser-TOFU log key pinning + zero-dependency Service Worker (`/sw.js`) for offline `/verify` reload | `Verify` & `Watchdog` |
| **Extra:** Red-Team Insider Lab & Live Fuzzer | DB-mutating attacks & restore gated behind `CHIEF_ADMIN` inline login; `Split-View Server`, `Auto Attack Tester` (capped `<=100`), and `1 Lakh Speed Test` open to all judges | `Attack Lab` |
| **Extra:** Independent Monitor Audit Feed | Mirror state, accepted checkpoint, tamper diff classification, and broken red Merkle path visualizer | `Watchdog` |

---

## 3. Architecture & Trust Boundary Summary

```mermaid
flowchart LR
    subgraph Untrusted["Untrusted Zone (Department Side)"]
        Clerk["Dept Issuer Console"]
        Vault[("dept_vault SQLite\nAES-256-GCM Encrypted PII\n(Crypto-Shreddable DEKs)")]
        Clerk --> Vault
    end

    subgraph Public["Public Transparency Zone (Zero PII)"]
        Log[("public_log_entries\nSalted Commit Hashes + Metadata\nRFC 6962/9162 Merkle Log")]
        SMT["256-bit Sparse Merkle Tree\n(Latest Version & Revocation)"]
        CP["Ed25519 Signed Checkpoint\n(192-char QR Payload)"]
        Log --> CP
        SMT --> CP
    end

    subgraph Witnesses["Independent Witness Zone"]
        Mon["Independent Monitor\n(Mirror + Tamper Classifier)"]
        Cit["Citizen Offline Verifier\n(SubtleCrypto + @noble/ed25519)"]
        Gossip["Phone-to-Phone QR-Gossip\n(Fork / Split-View Detection)"]
        Fed["Cross-State Federation\nMH <-> KA Cross-Anchors"]
    end

    Clerk -- "salted commitment + dept sig" --> Log
    Clerk -- "update state key" --> SMT
    Log --> Mon
    CP --> Mon
    CP --> Cit
    CP --> Gossip
    CP --> Fed
```

- **Untrusted Dept Vault (`dept_vault`):** Stores AES-256-GCM encrypted synthetic fields and per-record Data Encryption Keys (DEKs). A compromised clerk/admin can tamper here, triggering Monitor alerts.
- **Zero-PII Public Log (`public_log_entries`):** Stores only salted cryptographic commitments, non-PII metadata (`dept`, `rid`, `v`, `status`, `prev`, `at`, `kid`, `isig`), leaf hashes, and signed checkpoints. Zero bytes of personal data enter the public log.
- **Independent Witnesses:** The Monitor, offline browser verifier, citizen QR-Gossip peers, and peer state log (`sakshi.in/ka-revenue`) operate outside the issuing department's trust boundary.

---

## 4. Reproducible Setup & Test Commands

### One-Click Startup (Windows PowerShell)
```powershell
.\start.ps1
```
Automatically bootstraps `backend\.venv` and `frontend\node_modules` if missing, then opens FastAPI (`http://127.0.0.1:8000/docs`) and Next.js (`http://localhost:3000`) in two PowerShell windows.

### Manual Startup

**Windows PowerShell**
```powershell
# Backend
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn api.main:app --host 127.0.0.1 --port 8000

# Frontend (new terminal)
cd frontend
npm install
npm run dev
```

**macOS / Linux Bash**
```bash
# Backend
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn api.main:app --host 127.0.0.1 --port 8000

# Frontend (new terminal)
cd frontend
npm install
npm run dev
```

### Verification & Test Commands
```powershell
# Full backend pytest suite
backend\.venv\Scripts\python.exe -m pytest backend/tests/test_core.py backend/tests/test_features.py backend/tests/test_api.py -v

# 16-class randomized attack fuzzer (Hypothesis)
backend\.venv\Scripts\python.exe backend/tests/fuzz_attacks.py

# Scale benchmark (1,000 -> 100,000 records)
backend\.venv\Scripts\python.exe backend/tests/bench.py

# Frontend typecheck, lint & production build
cd frontend
npx tsc --noEmit
npm run lint
npm run build
```

### Deployment (Render + Vercel)
- **Backend (`render.yaml` + `backend/Dockerfile`):** Deploy `backend/` as a Docker web service with health check `/api/health`. Set `CORS_ORIGINS` to your deployed frontend origin(s), comma-separated (e.g., `https://your-sakshi-frontend.vercel.app`). Passing `CORS_ORIGINS=*` enables wildcard CORS with `allow_credentials=False`.
- **Frontend (`frontend/.env.example`):** Deploy `frontend/` on Vercel and set `NEXT_PUBLIC_API_URL` to your deployed backend URL (trailing slashes are stripped automatically in `src/lib/api.ts`).

---

## 5. Verified Benchmarks (Fresh Run Output)

Measured on Windows with `backend\.venv\Scripts\python.exe` (Python 3.14.0):

### Test Suite (`pytest`)
- **Result:** `28 passed, 1 warning in 6.06s` (covers RFC 6962 exhaustive checks 1–65, all 6 red-team attacks & restores, key rotation/revocation, SMT latest-version proofs, selective disclosure, crypto-shredding, cross-state federation, zero-PII enforcement, and 10k benchmark assertion).

### 16-Class Attack Fuzzer (`backend/tests/fuzz_attacks.py`, Hypothesis)
```text
SAKSHI Hardened Fuzzer (Hypothesis) — 16 Attack Classes
  backdate_entry                    366 /  366
  replace_commit                    263 /  263
  delete_one                         63 /   63
  truncate_tail                      74 /   74
  reorder_two                        68 /   68
  insert_retroactive                 74 /   74
  resurrect_after_revoke             70 /   70
  reissue_v1                         89 /   89
  broken_link                        68 /   68
  backdate_v2_before_v1              81 /   81
  backdate_checkpoint_ts             60 /   60
  forged_log_key_checkpoint          55 /   55
  post_revocation_dept_forgery       71 /   71
  forge_unlogged_record              70 /   70
  split_view_same_size               69 /   69
  split_view_rewritten_history       59 /   59
-------------------------------------------------------
Sakshi Detected : 1600/1600 (Missed: 0)
Honest Runs     : 400 (False Alarms: 0)
Naive Baseline  : 27.2% caught on same monitor attacks
Wall Time       : 23.55s
```

### RFC 6962 Scale Benchmark (`backend/tests/bench.py`, 500 random probes each)
```text
  1,000 records | build  0.00s | verify avg 0.101ms p99 0.237ms max 0.299ms | proof 10h (320B) | QR 192 chars | <2s: True
 10,000 records | build  0.03s | verify avg 0.103ms p99 0.191ms max 0.226ms | proof 14h (448B) | QR 192 chars | <2s: True
100,000 records | build  0.26s | verify avg 0.106ms p99 0.204ms max 0.364ms | proof 17h (544B) | QR 192 chars | <2s: True
```

### Frontend Verification
- `npx tsc --noEmit`: passed (exit code `0`)
- `npm run lint`: passed (exit code `0`)
- `npm run build`: Next.js 16.5.3 (Turbopack) compiled in `1016ms`, TypeScript finished in `2.9s`, static routes `/` and `/_not-found` prerendered in `316ms`.

---

## 6. Production Scaling & Threat Model

### Production Scaling Path
- **Storage & Sequencing:** Replace single-node SQLite (`backend/data/sakshi.db`) with PostgreSQL + a dedicated Trillian / Tessera append-only log sequencer for horizontal read replicas and multi-AZ durability.
- **Key Management:** Replace local `SAKSHI_KEY_SEED`-wrapped Ed25519 keys with FIPS 140-3 Cloud HSM / KMS signing keys backed by Parichay SSO and hardware DSC tokens.
- **Independent Witnessing:** Deploy `watchdog/` (and multiple civic/CSO witness nodes) in separate cloud accounts with `PINNED_LOG_KEYS_JSON` pinned out-of-band.
- **Cold-Start Resilience:** The frontend automatically polls `/api/health` (`waitForBackendReady`, up to 55s) with a calm waking banner so sleeping free-tier containers recover seamlessly without requiring manual refreshes.

### Honest Trust Boundaries & Ethics
- **Zero-PII Public Log vs Vault Access:** Public log entries (`public_log_entries`) store only salted SHA-256 commitments and non-PII accountability metadata. Plaintext fields and geo-evidence photo bytes live strictly encrypted in `dept_vault` and require either the citizen's per-record QR holder capability token (`&h=`) or an authorized issuing officer.
- **Offline QR vs Live Global Consistency:** Offline QR verification (backed by `/sw.js` cached app shell) mathematically proves inclusion against a **pinned/trusted signed checkpoint**, *not* live global consistency on its own. Detecting equivocation requires **QR-Gossip**, the **Independent External Watchdog**, or cross-state checkpoint anchoring.
- **Geo-Photo & Issuance Truth Boundary:** Hash-locking binds photo bytes and officer-supplied GPS/timestamp metadata to the record *after* issuance; it cannot cryptographically prove physical presence or prevent false data entered *before* signing (EXIF/GPS can be spoofed client-side without hardware attestation).
- **Crypto-Shredding Disclaimer:** Deleting the per-record AES-256-GCM DEK in `dept_vault` is a privacy-first technical design compatible with erasure principles (such as DPDP), **not legal advice** or formal statutory compliance certification.
- **Synthetic Data Only:** All seeded departments, 7/12 extracts, RTI replies, municipal certificates, and PWD tenders are **100% synthetic** demo records containing **zero real citizen PII**.
