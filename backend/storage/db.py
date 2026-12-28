"""
Strict SQLite storage layer for Sakshi.
Maintains physical table separation between:
  - public_log_entries (ZERO PII — commitments and metadata only)
  - checkpoints (signed tree heads + compact QR payloads)
  - dept_vault (AES-256-GCM encrypted PII + salts; crypto-shreddable)
  - federation_anchors (cross-state checkpoint anchor receipts)

Composite PRIMARY KEY (origin, leaf_index) allows two independent state logs
(sakshi.in/mh-revenue and sakshi.in/ka-revenue) to each start at leaf_index 0.
No Monitor logic lives in this module.
"""
from __future__ import annotations

import sqlite3
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional

DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "data" / "sakshi.db"


class SakshiDB:
    """Thread-safe SQLite wrapper enforcing strict Zero-PII table separation."""

    def __init__(self, db_path: Optional[Path | str] = None) -> None:
        self.db_path = Path(db_path) if db_path is not None else DEFAULT_DB_PATH
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        with self._lock:
            cur = self._conn.cursor()
            cur.executescript(
                """
                CREATE TABLE IF NOT EXISTS public_log_entries (
                    origin TEXT NOT NULL,
                    leaf_index INTEGER NOT NULL,
                    entry_json TEXT NOT NULL,
                    leaf_hash_hex TEXT NOT NULL,
                    dept TEXT NOT NULL,
                    record_id TEXT NOT NULL,
                    version INTEGER NOT NULL,
                    status TEXT NOT NULL,
                    issued_at INTEGER NOT NULL,
                    PRIMARY KEY (origin, leaf_index)
                );

                CREATE TABLE IF NOT EXISTS checkpoints (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    origin TEXT NOT NULL,
                    key_id TEXT NOT NULL,
                    size INTEGER NOT NULL,
                    root_hex TEXT NOT NULL,
                    ts INTEGER NOT NULL,
                    sig_hex TEXT NOT NULL,
                    compact_b64 TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS dept_vault (
                    dept TEXT NOT NULL,
                    record_id TEXT NOT NULL,
                    version INTEGER NOT NULL,
                    nonce_hex TEXT NOT NULL,
                    ciphertext_hex TEXT NOT NULL,
                    dek_hex TEXT,
                    is_shredded INTEGER DEFAULT 0,
                    PRIMARY KEY (dept, record_id, version)
                );

                CREATE TABLE IF NOT EXISTS federation_anchors (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    source_origin TEXT NOT NULL,
                    target_origin TEXT NOT NULL,
                    anchor_index INTEGER NOT NULL,
                    entry_json TEXT NOT NULL,
                    source_cp_json TEXT NOT NULL,
                    target_cp_json TEXT NOT NULL,
                    anchored_at INTEGER NOT NULL
                );

                CREATE TABLE IF NOT EXISTS record_issuer_meta (
                    origin TEXT NOT NULL,
                    dept TEXT NOT NULL,
                    record_id TEXT NOT NULL,
                    version INTEGER NOT NULL,
                    authority_json TEXT NOT NULL,
                    PRIMARY KEY (origin, dept, record_id, version)
                );

                CREATE TABLE IF NOT EXISTS record_geo_meta (
                    origin TEXT NOT NULL,
                    dept TEXT NOT NULL,
                    record_id TEXT NOT NULL,
                    version INTEGER NOT NULL,
                    meta_json TEXT NOT NULL,
                    PRIMARY KEY (origin, dept, record_id, version)
                );

                CREATE TABLE IF NOT EXISTS signing_keys (
                    entity TEXT NOT NULL,
                    key_id TEXT NOT NULL,
                    seed_material TEXT NOT NULL,
                    public_key_hex TEXT NOT NULL,
                    created_at INTEGER NOT NULL,
                    revoked_at INTEGER,
                    revocation_reason TEXT NOT NULL DEFAULT '',
                    is_active INTEGER NOT NULL DEFAULT 1,
                    PRIMARY KEY (entity, key_id)
                );

                CREATE TABLE IF NOT EXISTS record_holder_tokens (
                    origin TEXT NOT NULL,
                    dept TEXT NOT NULL,
                    record_id TEXT NOT NULL,
                    token_hash TEXT NOT NULL,
                    token_enc TEXT NOT NULL DEFAULT '',
                    is_demo_seeded INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (origin, dept, record_id)
                );

                CREATE INDEX IF NOT EXISTS idx_public_log_record
                    ON public_log_entries (origin, dept, record_id, version);
                CREATE INDEX IF NOT EXISTS idx_checkpoints_origin
                    ON checkpoints (origin, id);
                """
            )
            self._conn.commit()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def clear_all_tables(self) -> None:
        with self._lock:
            cur = self._conn.cursor()
            cur.executescript(
                """
                DELETE FROM public_log_entries;
                DELETE FROM checkpoints;
                DELETE FROM dept_vault;
                DELETE FROM federation_anchors;
                DELETE FROM record_issuer_meta;
                DELETE FROM record_geo_meta;
                DELETE FROM signing_keys;
                DELETE FROM record_holder_tokens;
                """
            )
            self._conn.commit()

    # ---------------------------------------------------- public_log_entries
    def insert_log_entry(
        self,
        origin: str,
        leaf_index: int,
        entry_json: str,
        leaf_hash_hex: str,
        dept: str,
        record_id: str,
        version: int,
        status: str,
        issued_at: int,
    ) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO public_log_entries
                    (origin, leaf_index, entry_json, leaf_hash_hex, dept, record_id, version, status, issued_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (origin, leaf_index, entry_json, leaf_hash_hex, dept, record_id, version, status, issued_at),
            )
            self._conn.commit()

    def get_log_entries(self, origin: str) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM public_log_entries WHERE origin = ? ORDER BY leaf_index ASC",
                (origin,),
            ).fetchall()
            return [dict(r) for r in rows]

    def get_all_log_entries(self) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM public_log_entries ORDER BY origin ASC, leaf_index ASC"
            ).fetchall()
            return [dict(r) for r in rows]

    def get_log_entry_by_index(self, origin: str, leaf_index: int) -> Optional[Dict[str, Any]]:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM public_log_entries WHERE origin = ? AND leaf_index = ?",
                (origin, leaf_index),
            ).fetchone()
            return dict(row) if row else None

    def replace_origin_entries(self, origin: str, entries: List[Dict[str, Any]]) -> None:
        """Replace all public_log_entries rows for an origin (used by Red-Team mutations)."""
        with self._lock:
            cur = self._conn.cursor()
            cur.execute("DELETE FROM public_log_entries WHERE origin = ?", (origin,))
            cur.executemany(
                """
                INSERT INTO public_log_entries
                    (origin, leaf_index, entry_json, leaf_hash_hex, dept, record_id, version, status, issued_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        origin,
                        e["leaf_index"],
                        e["entry_json"],
                        e["leaf_hash_hex"],
                        e["dept"],
                        e["record_id"],
                        e["version"],
                        e["status"],
                        e["issued_at"],
                    )
                    for e in entries
                ],
            )
            self._conn.commit()

    def update_log_entry(
        self,
        origin: str,
        leaf_index: int,
        entry_json: str,
        leaf_hash_hex: str,
        issued_at: Optional[int] = None,
    ) -> None:
        """In-place mutation of a row (ONLY used by Red-Team attack simulations)."""
        with self._lock:
            if issued_at is not None:
                self._conn.execute(
                    """
                    UPDATE public_log_entries
                    SET entry_json = ?, leaf_hash_hex = ?, issued_at = ?
                    WHERE origin = ? AND leaf_index = ?
                    """,
                    (entry_json, leaf_hash_hex, issued_at, origin, leaf_index),
                )
            else:
                self._conn.execute(
                    """
                    UPDATE public_log_entries
                    SET entry_json = ?, leaf_hash_hex = ?
                    WHERE origin = ? AND leaf_index = ?
                    """,
                    (entry_json, leaf_hash_hex, origin, leaf_index),
                )
            self._conn.commit()

    def delete_log_entry_and_compact(self, origin: str, leaf_index: int) -> None:
        """Delete a row and re-number subsequent indices (ONLY used by Red-Team simulations)."""
        with self._lock:
            rows = self.get_log_entries(origin)
            remaining = [r for r in rows if r["leaf_index"] != leaf_index]
            for new_idx, row in enumerate(remaining):
                row["leaf_index"] = new_idx
            self.replace_origin_entries(origin, remaining)

    # ----------------------------------------------------------- checkpoints
    def insert_checkpoint(
        self,
        origin: str,
        key_id: str,
        size: int,
        root_hex: str,
        ts: int,
        sig_hex: str,
        compact_b64: str,
    ) -> int:
        with self._lock:
            cur = self._conn.execute(
                """
                INSERT INTO checkpoints (origin, key_id, size, root_hex, ts, sig_hex, compact_b64)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (origin, key_id, size, root_hex, ts, sig_hex, compact_b64),
            )
            self._conn.commit()
            return int(cur.lastrowid)

    def get_latest_checkpoint(self, origin: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM checkpoints WHERE origin = ? ORDER BY id DESC LIMIT 1",
                (origin,),
            ).fetchone()
            return dict(row) if row else None

    def get_checkpoints(self, origin: str, limit: int = 50) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM checkpoints WHERE origin = ? ORDER BY id DESC LIMIT ?",
                (origin, limit),
            ).fetchall()
            return [dict(r) for r in rows]

    # ------------------------------------------------------------ dept_vault
    def upsert_vault_entry(
        self,
        dept: str,
        record_id: str,
        version: int,
        nonce_hex: str,
        ciphertext_hex: str,
        dek_hex: Optional[str],
        is_shredded: int = 0,
    ) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO dept_vault
                    (dept, record_id, version, nonce_hex, ciphertext_hex, dek_hex, is_shredded)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(dept, record_id, version) DO UPDATE SET
                    nonce_hex = excluded.nonce_hex,
                    ciphertext_hex = excluded.ciphertext_hex,
                    dek_hex = excluded.dek_hex,
                    is_shredded = excluded.is_shredded
                """,
                (dept, record_id, version, nonce_hex, ciphertext_hex, dek_hex, is_shredded),
            )
            self._conn.commit()

    def get_vault_entry(self, dept: str, record_id: str, version: int) -> Optional[Dict[str, Any]]:
        with self._lock:
            row = self._conn.execute(
                """
                SELECT * FROM dept_vault
                WHERE dept = ? AND record_id = ? AND version = ?
                """,
                (dept, record_id, version),
            ).fetchone()
            return dict(row) if row else None

    def shred_vault_entry(self, dept: str, record_id: str, version: int) -> bool:
        with self._lock:
            cur = self._conn.execute(
                """
                UPDATE dept_vault
                SET dek_hex = NULL, is_shredded = 1
                WHERE dept = ? AND record_id = ? AND version = ?
                """,
                (dept, record_id, version),
            )
            self._conn.commit()
            return cur.rowcount > 0

    def shred_all_versions(self, dept: str, record_id: str) -> int:
        with self._lock:
            cur = self._conn.execute(
                """
                UPDATE dept_vault
                SET dek_hex = NULL, is_shredded = 1
                WHERE dept = ? AND record_id = ?
                """,
                (dept, record_id),
            )
            self._conn.commit()
            return int(cur.rowcount)

    # ---------------------------------------------------- federation_anchors
    def insert_federation_anchor(
        self,
        source_origin: str,
        target_origin: str,
        anchor_index: int,
        entry_json: str,
        source_cp_json: str,
        target_cp_json: str,
        anchored_at: int,
    ) -> int:
        with self._lock:
            cur = self._conn.execute(
                """
                INSERT INTO federation_anchors
                    (source_origin, target_origin, anchor_index, entry_json, source_cp_json, target_cp_json, anchored_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (source_origin, target_origin, anchor_index, entry_json, source_cp_json, target_cp_json, anchored_at),
            )
            self._conn.commit()
            return int(cur.lastrowid)

    def get_federation_anchors(self) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM federation_anchors ORDER BY id ASC"
            ).fetchall()
            return [dict(r) for r in rows]

    # --------------------------------------------------- record_issuer_meta
    def upsert_issuer_meta(
        self,
        origin: str,
        dept: str,
        record_id: str,
        version: int,
        authority_json: str,
    ) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO record_issuer_meta
                    (origin, dept, record_id, version, authority_json)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(origin, dept, record_id, version) DO UPDATE SET
                    authority_json = excluded.authority_json
                """,
                (origin, dept, record_id, version, authority_json),
            )
            self._conn.commit()

    def get_issuer_meta(
        self,
        origin: str,
        dept: str,
        record_id: str,
        version: int,
    ) -> Optional[str]:
        with self._lock:
            row = self._conn.execute(
                """
                SELECT authority_json FROM record_issuer_meta
                WHERE origin = ? AND dept = ? AND record_id = ? AND version = ?
                """,
                (origin, dept, record_id, version),
            ).fetchone()
            return str(row["authority_json"]) if row else None

    # ------------------------------------------------------ record_geo_meta
    def upsert_geo_meta(
        self,
        origin: str,
        dept: str,
        record_id: str,
        version: int,
        meta_json: str,
    ) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO record_geo_meta
                    (origin, dept, record_id, version, meta_json)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(origin, dept, record_id, version) DO UPDATE SET
                    meta_json = excluded.meta_json
                """,
                (origin, dept, record_id, version, meta_json),
            )
            self._conn.commit()

    def get_geo_meta(
        self,
        origin: str,
        dept: str,
        record_id: str,
        version: int,
    ) -> Optional[str]:
        with self._lock:
            row = self._conn.execute(
                """
                SELECT meta_json FROM record_geo_meta
                WHERE origin = ? AND dept = ? AND record_id = ? AND version = ?
                """,
                (origin, dept, record_id, version),
            ).fetchone()
            return str(row["meta_json"]) if row else None

    # ---------------------------------------------------------- signing_keys
    def upsert_signing_key(
        self,
        entity: str,
        key_id: str,
        seed_material: str,
        public_key_hex: str,
        created_at: int,
        revoked_at: Optional[int],
        revocation_reason: str,
        is_active: bool,
    ) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO signing_keys
                    (entity, key_id, seed_material, public_key_hex, created_at, revoked_at, revocation_reason, is_active)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(entity, key_id) DO UPDATE SET
                    seed_material = excluded.seed_material,
                    public_key_hex = excluded.public_key_hex,
                    created_at = excluded.created_at,
                    revoked_at = excluded.revoked_at,
                    revocation_reason = excluded.revocation_reason,
                    is_active = excluded.is_active
                """,
                (
                    entity,
                    key_id,
                    seed_material,
                    public_key_hex,
                    int(created_at),
                    int(revoked_at) if revoked_at is not None else None,
                    revocation_reason or "",
                    1 if is_active else 0,
                ),
            )
            self._conn.commit()

    def get_signing_keys(self) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM signing_keys ORDER BY entity ASC, created_at ASC, key_id ASC"
            ).fetchall()
            return [dict(r) for r in rows]

    # -------------------------------------------------- record_holder_tokens
    def upsert_holder_token(
        self,
        origin: str,
        dept: str,
        record_id: str,
        token_hash: str,
        token_enc: str = "",
        is_demo_seeded: bool = False,
    ) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO record_holder_tokens
                    (origin, dept, record_id, token_hash, token_enc, is_demo_seeded)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(origin, dept, record_id) DO UPDATE SET
                    token_hash = excluded.token_hash,
                    token_enc = excluded.token_enc,
                    is_demo_seeded = excluded.is_demo_seeded
                """,
                (
                    origin,
                    dept,
                    record_id,
                    token_hash,
                    token_enc,
                    1 if is_demo_seeded else 0,
                ),
            )
            self._conn.commit()

    def get_holder_token_row(
        self,
        origin: str,
        dept: str,
        record_id: str,
    ) -> Optional[Dict[str, Any]]:
        with self._lock:
            row = self._conn.execute(
                """
                SELECT * FROM record_holder_tokens
                WHERE origin = ? AND dept = ? AND record_id = ?
                """,
                (origin, dept, record_id),
            ).fetchone()
            return dict(row) if row else None
