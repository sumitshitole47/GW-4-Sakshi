# SAKSHI (साक्षी) — Locked Round 2 System Architecture
**Team:** Think Sync | **Competition:** GDG DIT × INCURSION 2027 | **Track:** Glass Wall — GW-4 (Bharat Trust Log)

---

## 1. Strict Trust Boundary & Zero-PII Rule
- **Untrusted Zone (Department Side):** `dept_vault` SQLite table + Department Issuer Console. A rogue clerk, contractor, or compromised server can attempt to alter, delete, reorder, backdate, or split-view records.
- **Public Transparency Zone (`public_log`):** Stores **ONLY** salted cryptographic commitments (`commit`), non-PII metadata (`dept`, `rid`, `v`, `status`, `prev`, `at`, `kid`, `isig`), RFC 6962 leaf hashes, and Ed25519 Signed Checkpoints. **0 bytes of personal data (PII)** ever enter `public_log`.
- **Independent Witness Zone (Outside Trust Boundary):**
  1. **Independent Monitor (`backend/core/monitor.py`):** Maintains its own leaf mirror and accepted checkpoint; detects tampering, deletion, backdating, reordering, broken version chains, and post-revocation key forgeries.
  2. **Citizen Offline Verifier & QR-Gossip Witnesses:** Runs pure-browser cryptographic verification (`SubtleCrypto` SHA-256 + `@noble/ed25519`) even with the backend turned OFF. Citizens/CSCs compare ~143-byte signed checkpoints over QR to catch split-view servers offline.
  3. **Cross-State Federation:** Independent Maharashtra (`sakshi.in/mh-revenue`) and Karnataka (`sakshi.in/ka-revenue`) logs cross-anchor each other's checkpoints.

## 2. Already-Verified Phase 1 Cryptographic Core (`backend/core/`)
**DO NOT rewrite or weaken `backend/core/*.py`.** All modules are pre-verified:
- `merkle.py`: RFC 6962/9162 `MerkleLog`, `verify_inclusion`, `verify_consistency`, `trace_inclusion_path` (for visual SVG tree).
- `checkpoints.py`: `Checkpoint`, `sign_checkpoint`, `verify_checkpoint`, `gossip_compare`, compact QR codec (`to_qr_string`/`from_qr_string`).
- `keys.py`: `KeyRegistry` (separate Log Operator keys vs per-department Issuer keys, rotation, revocation preserving historical pre-revocation validity).
- `records.py`: Per-field salted commitments, Selective Disclosure bundles, AES-256-GCM Crypto-Shredding (DPDP erasure-friendly design), strict `check_version_chain`.
- `smt.py`: 256-bit `SparseMerkleTree` proving a record is the **LATEST version and NOT revoked**.
- `monitor.py`: Independent `Monitor` with smart diff classification (`RECORD_DELETED`, `RECORD_MODIFIED`, `RECORD_REORDERED`, `RECORD_INSERTED_RETROACTIVELY`).
- `federation.py`: Cross-state MH <-> KA checkpoint anchoring & cryptographic verification.

## 3. Locked Backend API Contract (`http://127.0.0.1:8000`)
All endpoints return JSON. CORS enabled for `http://localhost:3000` and `http://127.0.0.1:3000`.

### Public Log, Issuance & Verification
- `GET  /api/health` — System health, log size, SMT root, monitor status, active keys.
- `GET  /api/keys` — Public Key Registry (public keys ONLY — never private keys!).
- `GET  /api/records` — List all records (supports `?dept=REV-LAND`, returns latest version, history chain, shredded status, leaf index).
- `GET  /api/records/{record_id}/proof` — Full citizen verification packet: entry JSON, Merkle inclusion proof, `trace_inclusion_path` (for SVG tree), latest signed checkpoint + QR string, SMT latest-version proof, and optional vault fields (if not shredded). Query-param alias: `GET /api/record/proof?record_id=...&dept=...&version=...` (safe for IDs containing `/`).
- `POST /api/records/issue` — Issue `v1` synthetic record (`dept`, `record_id`, `fields: dict`). Encrypts PII in `dept_vault`, commits ONLY salted hash to `public_log`, updates SMT, signs new Checkpoint, triggers Monitor audit.
- `POST /api/records/{record_id}/correct` — Append `v2+` (`CORRECTED`) linked to `prev_leaf_hex`. Never overwrites `v1`. Query-param alias: `POST /api/record/correct?record_id=...&dept=...`.
- `POST /api/records/{record_id}/revoke` — Append `REVOKED` linked entry; updates SMT so old `v1`/`v2` fail latest-version check. Query-param alias: `POST /api/record/revoke?record_id=...&dept=...`.
- `POST /api/records/{record_id}/disclosure` — Generate selective disclosure bundle given `reveal_keys: list[str]`. Query-param alias: `POST /api/record/disclosure?record_id=...&dept=...`.
- `POST /api/records/verify-disclosure` — Cryptographically verify a selective disclosure bundle against `record_commit`.
- `POST /api/records/{record_id}/shred` — DPDP Crypto-Shredding: deletes per-record AES-256-GCM key in `dept_vault`. Returns proof that PII is now unreadable while Merkle log proof remains intact. Query-param alias: `POST /api/record/shred?record_id=...&dept=...&version=...`.
- `POST /api/verify/online` — Server-side verification check (leaf inclusion + checkpoint sig + issuer key lifecycle + SMT latest-version check).
- `GET  /api/qr?payload=<str>` — Renders a crisp `image/png` QR code for a checkpoint or verification payload.

### Keys, Monitor, QR-Gossip & Federation
- `POST /api/keys/rotate` — Rotate a department's Ed25519 key (`dept`, `new_key_id`, `revoke_old: bool`, `reason`).
- `POST /api/keys/revoke` — Revoke a department key (`dept`, `key_id`, `reason`).
- `GET  /api/monitor/status` — Independent Monitor state (mirror size, accepted checkpoint, audit count, alert history, tamper diff + broken Merkle path trace).
- `POST /api/monitor/audit` — Run an immediate independent Monitor audit against the current DB state.
- `POST /api/gossip/compare` — Compare two QR checkpoint payloads (`qr_a`, `qr_b`, optional `fetch_consistency: bool`).
- `GET  /api/federation/status` — Maharashtra & Karnataka log sizes, roots, and cross-anchor history.
- `POST /api/federation/anchor` — Cross-anchor MH checkpoint into KA log (and/or KA into MH) and return cryptographic `verify_cross_anchor` proof.

### Judge Red-Team Lab & Scale Benchmark
- `POST /api/redteam/attack` — Execute a REAL insider attack against the live DB (`attack_type`: `backdate_entry` | `modify_content` | `delete_record` | `reorder_records` | `post_revocation_forgery` | `split_view_fork`) and immediately return **Sakshi Monitor Verdict vs Naive Signed-DB Verdict** + exact red Merkle tree trace!
- `POST /api/redteam/restore` — Restore clean synthetic state after red-team attacks so judges can test repeatedly.
- `POST /api/redteam/fuzz` — Run live randomized attack fuzzer (`trials`: default 320 for instant UI response, configurable up to 1600) returning Sakshi % vs Naive % + per-class breakdown.
- `POST /api/benchmark/run` — Run live 1,00,000-record RFC 6962 benchmark (`records`: default 100000) returning exact build time, avg/p99/max verification ms, proof bytes, and `< 2s` pass verdict.

## 5. Phase 1–3 Hardening & Production Architecture Extensions
- **Persisted Encrypted Key Lifecycle (`backend/storage/db.py` `signing_keys`):** Ed25519 signing keys are AES-256-GCM wrapped using a key derived from `SAKSHI_KEY_SEED` and persisted immediately on rotation/revocation so restarts preserve key history.
- **Per-Record Holder Capability Token (`record_holder_tokens`):** Each record gets a 128-bit URL-safe `holder_token` (SHA-256 hash stored for constant-time comparison; AES-256-GCM encrypted copy for issuing/demo retrieval). Anonymous `/api/record/proof` and `/api/verify/online` return `pii_unlocked: false`, `fields: null`, and `geo_evidence.image_data_url: null` while preserving full Merkle, SMT, `field_hashes`, and `issuer_authority` accountability metadata. Printed/shared `/verify` QR links carry `&h=<holder_token>`.
- **Hash-Locked Geo-Tagged Photo Evidence (`record_geo_meta`):** Optional client-compressed photo (`<= 300 KB`, JPEG/PNG/WebP) with server-verified SHA-256 digest locked in the Merkle commitment; raw photo bytes reside strictly in `dept_vault` and are destroyed on DPDP crypto-shredding.
- **Standalone External Watchdog (`watchdog/`):** Separate FastAPI microservice sharing zero DB, private keys, or memory with `sakshi-backend`. Polls `/api/log/checkpoint` and `/api/log/consistency` over HTTP, pins keys via `PINNED_LOG_KEYS_JSON` or TOFU, verifies Ed25519 signatures and RFC 6962 consistency proofs, and alerts on rollback, equivocation, key substitution, or broken proofs.
- **Frontend Trust Anchors & Offline PWA Shell:** `trust-anchors.ts` validates log keys against `NEXT_PUBLIC_PINNED_LOG_KEYS` or browser TOFU pinning (`localStorage`). `public/sw.js` + `manifest.webmanifest` cache `/verify` and static bundles (explicitly bypassing `/api/*`) so `/verify?id=...&cp=...` reloads cleanly in airplane mode.
- **Input Caps, RBAC & Cold-Start Resilience:** Strict Pydantic caps (`record_id <= 120`, `<= 30` keys, value `<= 2,000` chars, total JSON `<= 20,000` bytes). DB-mutating red-team routes require `CHIEF_ADMIN` (`MH-ADMIN-01` inline login); compute routes (`fuzz`, `benchmark`) remain open with strict caps + concurrency guard. `waitForBackendReady` polls `/api/health` for sleeping Render free-tier instances.

### Production Scaling & Threat Model
- **Production Scaling:** SQLite → PostgreSQL + Trillian/Tessera sequencer; local wrapped keys → FIPS 140-3 Cloud HSM + Parichay hardware DSC; multi-organization independent `watchdog/` witnesses pinned out-of-band.
- **Threat Model & Honest Boundaries:** Detects post-issuance modification, deletion, reordering, backdating, post-revocation forgery, key substitution, and split-view equivocation (via gossip/watchdog/federation). Cannot prevent false data or spoofed client GPS/EXIF entered prior to signing.

## 4. Frontend Design System & Navigation (`frontend/`)
- **Theme:** Clean, trustworthy **Light Civic DPI Theme** (warm alabaster `#F8FAFC`, crisp white cards `#FFFFFF`, deep civic navy `#0F172A`, emerald verified green `#15803D`, saffron/amber warning `#D97706`, crimson tamper alert `#DC2626`). No dark hacker templates.
- **Localization:** Full **English (EN) / हिन्दी (HI) / मराठी (MR)** switcher in top navbar.
- **Guided 2-Minute Judge Story Mode:** Toggleable top walkthrough bar guiding non-technical judges step-by-step through all 6 proof moments (Issue → Verify & Visual Tree → Offline QR & Gossip → Tamper Attack & Red Tree → Revocation/Key Safety/Privacy → 1L Scale & Federation).
- **5 Navigation Tabs:**
  1. **Citizen Verifier (EN/HI/MR)** — Check any record, view interactive SVG Merkle path, toggle **True Offline Mode** (pure browser crypto, works with backend killed!), generate/verify Selective Disclosure, print official 7/12 / RTI certificate with scannable QR.
  2. **QR-Gossip Witness** — Interactive Two-Phone Offline Witness simulator + real camera/paste QR scanner catching Split-View attacks.
  3. **Department Console** — Issue synthetic 7/12 / RTI / Certificate / Tender, append `v2` correction, revoke, rotate/revoke signing keys, exercise DPDP Crypto-Shredding.
  4. **Public Monitor & Federation** — Independent audit feed, broken Merkle path visualizer, live MH ↔ KA cross-state anchoring.
  5. **Judge Red-Team & Scale Lab** — One-click insider attack buttons (Sakshi vs Naive Portal side-by-side), live Attack Fuzzer, and live 1,00,000-Record Benchmark chart.
