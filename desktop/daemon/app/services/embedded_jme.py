"""JME memory service embedded in the desktop daemon process.

Why embedded
------------
V1 only *proxied* an external JME at ``jme_base_url``. That forced every operator
to run a second process by hand before memory worked. V2 puts the same store
inside the daemon so a paired phone gets full memory with nothing else installed.

Compatibility contract
----------------------
The on-disk shape is deliberately a **subset of JME schema v6**, not a new
invention:

* ``memory_records`` keeps JME's column names, types and defaults, so a row
  imported from a real JME database lands without translation;
* ``memory_records_fts`` / ``memory_records_fts_zh`` use FTS5 external-content
  tables with the same trigger names (``memory_records_ai`` / ``_ad`` / ``_au``,
  ``memory_records_zh_ai`` / ``_ad`` / ``_au``), so a future reverse export is
  symmetric;
* nothing in this module ever opens the *source* database for writing. Import
  uses ``file:...?mode=ro`` (``&immutable=1`` as a fallback) and reads through
  the same helper the CC Switch reader already relies on.

Degradation policy
------------------
An unavailable FTS5 tokenizer is not an error: the store falls back to a
``LIKE``-based scan recorded as ``degraded_to_fts: true`` in the response, which
is exactly what the phone client already understands.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import sqlite3
import threading
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

from ..errors import ApiError, BadRequest, NotFound
from .cc_switch import read_only_uri

#: Bumped only when this module's own layout changes. Independent of JME's six
#: migrations on purpose: this store is a *consumer*, never a migration target.
EMBEDDED_SCHEMA_VERSION = 1

#: Same closed set the phone and JME both validate against.
MEMORY_TYPES = ("PROFILE", "SEMANTIC", "EPISODIC", "PROJECT", "WORKING", "REFLECTION")
MEMORY_STATUSES = ("ACTIVE", "ARCHIVED", "FORGOTTEN", "MERGED")

MAX_CONTENT = 100_000
MAX_SUMMARY = 4_000
MAX_LIMIT = 200
DEFAULT_LIMIT = 50
MAX_IMPORT_ROWS = 200_000
MAX_BATCH = 500

#: Columns a phone (or an import) may write. ``id``/timestamps are handled
#: separately, and derived bookkeeping (vector_*, search_text) is never accepted
#: from a caller.
WRITABLE_COLUMNS = (
    "memory_type",
    "content",
    "summary",
    "importance",
    "confidence",
    "status",
    "source_id",
    "expires_at",
    "metadata_json",
)

DDL_V1 = (
    """
    CREATE TABLE IF NOT EXISTS memory_sources (
        id TEXT PRIMARY KEY,
        source_type TEXT NOT NULL,
        source_name TEXT NOT NULL,
        uri TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS memory_records (
        id TEXT PRIMARY KEY,
        memory_type TEXT NOT NULL,
        content TEXT NOT NULL,
        summary TEXT,
        importance REAL NOT NULL DEFAULT 5.0,
        confidence REAL NOT NULL DEFAULT 0.5,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        source_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        accessed_at TEXT,
        expires_at TEXT,
        metadata_json TEXT,
        search_text TEXT,
        vector_status TEXT NOT NULL DEFAULT 'PENDING',
        vector_updated_at TEXT,
        forgotten_at TEXT,
        forget_reason TEXT,
        merged_into TEXT,
        source_candidate_id TEXT,
        content_hash TEXT NOT NULL DEFAULT '',
        sync_seq INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (source_id) REFERENCES memory_sources(id) ON DELETE SET NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS memory_audit_logs (
        id TEXT PRIMARY KEY,
        memory_id TEXT NOT NULL,
        action TEXT NOT NULL,
        actor TEXT,
        detail_json TEXT,
        created_at TEXT NOT NULL
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_embed_created_at ON memory_records(created_at)",
    "CREATE INDEX IF NOT EXISTS idx_embed_updated_at ON memory_records(updated_at)",
    "CREATE INDEX IF NOT EXISTS idx_embed_type ON memory_records(memory_type)",
    "CREATE INDEX IF NOT EXISTS idx_embed_status ON memory_records(status)",
    "CREATE INDEX IF NOT EXISTS idx_embed_hash ON memory_records(content_hash)",
    "CREATE INDEX IF NOT EXISTS idx_embed_seq ON memory_records(sync_seq)",
    "CREATE INDEX IF NOT EXISTS idx_embed_audit_memory ON memory_audit_logs(memory_id)",
    """
    CREATE TABLE IF NOT EXISTS jme_sync_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
    )
    """,
)

#: Trigram first (Chinese substring search), unicode61 second. Both are optional:
#: a SQLite build without FTS5 at all still works through the LIKE fallback.
FTS_VARIANTS: Tuple[Tuple[str, ...], ...] = (
    (
        "CREATE VIRTUAL TABLE IF NOT EXISTS memory_records_fts USING fts5("
        "search_text, content='memory_records', content_rowid='rowid', tokenize='trigram')",
        "CREATE VIRTUAL TABLE IF NOT EXISTS memory_records_fts_zh USING fts5("
        "search_text, content='memory_records', content_rowid='rowid', "
        "tokenize='unicode61 remove_diacritics 2')",
    ),
    (
        "CREATE VIRTUAL TABLE IF NOT EXISTS memory_records_fts USING fts5("
        "search_text, content='memory_records', content_rowid='rowid')",
        "CREATE VIRTUAL TABLE IF NOT EXISTS memory_records_fts_zh USING fts5("
        "search_text, content='memory_records', content_rowid='rowid')",
    ),
)

TRIGGERS = (
    """
    CREATE TRIGGER IF NOT EXISTS memory_records_ai AFTER INSERT ON memory_records BEGIN
        INSERT INTO memory_records_fts(rowid, search_text) VALUES (new.rowid, new.search_text);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS memory_records_ad AFTER DELETE ON memory_records BEGIN
        INSERT INTO memory_records_fts(memory_records_fts, rowid, search_text)
        VALUES ('delete', old.rowid, old.search_text);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS memory_records_au AFTER UPDATE ON memory_records BEGIN
        INSERT INTO memory_records_fts(memory_records_fts, rowid, search_text)
        VALUES ('delete', old.rowid, old.search_text);
        INSERT INTO memory_records_fts(rowid, search_text) VALUES (new.rowid, new.search_text);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS memory_records_zh_ai AFTER INSERT ON memory_records BEGIN
        INSERT INTO memory_records_fts_zh(rowid, search_text) VALUES (new.rowid, new.search_text);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS memory_records_zh_ad AFTER DELETE ON memory_records BEGIN
        INSERT INTO memory_records_fts_zh(memory_records_fts_zh, rowid, search_text)
        VALUES ('delete', old.rowid, old.search_text);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS memory_records_zh_au AFTER UPDATE ON memory_records BEGIN
        INSERT INTO memory_records_fts_zh(memory_records_fts_zh, rowid, search_text)
        VALUES ('delete', old.rowid, old.search_text);
        INSERT INTO memory_records_fts_zh(rowid, search_text) VALUES (new.rowid, new.search_text);
    END
    """,
)


def utc_now() -> str:
    """``2026-12-04T05:00:00Z`` — the format JME writes and sorts on."""
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def new_memory_id() -> str:
    return uuid.uuid4().hex


def content_hash(content: str) -> str:
    """Stable identity for a memory body; the import's idempotency key."""
    return hashlib.sha256((content or "").encode("utf-8")).hexdigest()


def segment_text(content: str, summary: Optional[str]) -> str:
    """CJK-friendly search text: unigrams *and* bigrams, plus ASCII words.

    A trigram tokenizer matches 3-character windows, so a 2-character Chinese
    query ("记忆") never hits it. Emitting bigrams explicitly makes short CJK
    queries work on the unicode61 index, exactly like JME's service layer does.

    Whitespace and punctuation stay as *word boundaries* — dropping them would
    fuse "alpha beta" into one token the index can never match again.
    """
    blob = f"{content or ''} {summary or ''}".strip()
    if not blob:
        return ""
    pieces: List[str] = []
    ascii_word: List[str] = []

    def flush_word() -> None:
        if ascii_word:
            pieces.append("".join(ascii_word).lower())
            ascii_word.clear()

    length = len(blob)
    for index, ch in enumerate(blob):
        if ch.isascii() and (ch.isalnum() or ch in "_-."):
            ascii_word.append(ch)
            continue
        flush_word()
        if "\u4e00" <= ch <= "\u9fff":
            pieces.append(ch)
            nxt = blob[index + 1] if index + 1 < length else ""
            if nxt and "\u4e00" <= nxt <= "\u9fff":
                pieces.append(ch + nxt)
        elif not ch.isascii() and ch.isalnum():
            pieces.append(ch.lower())
        # Whitespace and punctuation are pure boundaries.
    flush_word()
    # Deduplicate while preserving order: a repeated bigram bloats the index
    # without adding recall.
    seen = set()
    unique: List[str] = []
    for piece in pieces:
        if piece not in seen:
            seen.add(piece)
            unique.append(piece)
    return " ".join(unique)


#: Query-side filler removal, mirroring ``jme/app/core/search.py``. Without it a
#: whole question becomes an AND over every bigram and matches nothing.
QUERY_FILLERS = (
    "请问", "帮我", "麻烦", "告诉我", "你知道", "你还记得", "还记得",
    "我想知道", "我想问", "什么", "哪些", "哪个", "哪里", "怎么", "怎样",
    "为什么", "多少", "多久", "是不是", "是否", "吗", "呢", "吧",
    "我", "你", "他", "她", "它", "我们", "你们", "他们",
    "的", "是", "了", "也", "都", "在", "有", "和", "就", "而", "及", "或",
)

_CJK_RUN_RE = re.compile(
    "[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\U00020000-\U0002a6df]+"
)
_ASCII_WORD_RE = re.compile(r"[A-Za-z0-9]+")


def strip_query_fillers(query: str) -> str:
    result = query or ""
    for word in sorted(QUERY_FILLERS, key=len, reverse=True):
        result = result.replace(word, "")
    return result.strip()


def build_match_expression(query: str, operator: str = "AND") -> str:
    """Turn raw input into a *safe* FTS5 expression over the bigram index.

    Every term is a quoted literal, so ``AND``/``OR``/``NEAR``/``*`` typed by a
    user stay text and can never restructure the query. CJK runs contribute
    overlapping bigrams (unigrams when shorter than two characters) because the
    index stores exactly that segmentation; ASCII runs stay whole and lowercase.
    """
    terms: List[str] = []
    cursor = 0
    for match in _CJK_RUN_RE.finditer(query):
        terms.extend(
            '"' + word.lower() + '"'
            for word in _ASCII_WORD_RE.findall(query[cursor:match.start()])
        )
        run = match.group(0)
        bigrams = [run[index:index + 2] for index in range(len(run) - 1)]
        terms.extend('"' + item + '"' for item in (bigrams or list(run)))
        cursor = match.end()
    terms.extend('"' + word.lower() + '"' for word in _ASCII_WORD_RE.findall(query[cursor:]))
    if not terms:
        return ""
    return f" {operator} ".join(terms[:16])


def clamp_int(value: Any, default: int, low: int, high: int) -> int:
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return default
    return max(low, min(parsed, high))


def _norm_type(value: Any) -> str:
    text = str(value or "").strip().upper()
    if text not in MEMORY_TYPES:
        raise BadRequest("invalid_request", f"memory_type 必须是 {', '.join(MEMORY_TYPES)} 之一")
    return text


def _norm_status(value: Any) -> str:
    text = str(value or "").strip().upper()
    if text not in MEMORY_STATUSES:
        raise BadRequest("invalid_request", f"status 必须是 {', '.join(MEMORY_STATUSES)} 之一")
    return text


def _norm_text(value: Any, field: str, limit: int, required: bool = False) -> Optional[str]:
    if value is None:
        if required:
            raise BadRequest("invalid_request", f"{field} 不能为空")
        return None
    text = str(value)
    if required and not text.strip():
        raise BadRequest("invalid_request", f"{field} 不能为空")
    if len(text) > limit:
        raise BadRequest("invalid_request", f"{field} 超过 {limit} 字符")
    return text


def _norm_float(value: Any, field: str, default: float, low: float, high: float) -> float:
    if value is None:
        return default
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        raise BadRequest("invalid_request", f"{field} 必须是数字")
    if parsed != parsed:  # NaN
        raise BadRequest("invalid_request", f"{field} 不是有效数字")
    return max(low, min(parsed, high))


@dataclass
class ImportReport:
    """What a legacy import actually did — never a silent success."""

    source: str
    scanned: int = 0
    inserted: int = 0
    updated: int = 0
    unchanged: int = 0
    skipped: int = 0
    errors: List[str] = None  # type: ignore[assignment]
    fts: str = "ok"

    def __post_init__(self) -> None:
        if self.errors is None:
            self.errors = []

    def to_dict(self) -> Dict[str, Any]:
        return {
            "source": self.source,
            "scanned": self.scanned,
            "inserted": self.inserted,
            "updated": self.updated,
            "unchanged": self.unchanged,
            "skipped": self.skipped,
            "error_count": len(self.errors),
            "errors": self.errors[:20],
            "fts": self.fts,
        }


class EmbeddedJme:
    """Thread-safe SQLite-backed memory store living inside the daemon."""

    def __init__(self, db_path: Path, audit: Any = None) -> None:
        self.path = Path(db_path)
        self.audit = audit
        self._lock = threading.RLock()
        self._fts_mode = "unavailable"
        self._ready = False
        self._ensure_schema()

    # ------------------------------------------------------------------ schema
    def _connect(self) -> sqlite3.Connection:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        con = sqlite3.connect(str(self.path), timeout=10.0, check_same_thread=False)
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA foreign_keys=ON")
        con.execute("PRAGMA busy_timeout=5000")
        try:
            con.execute("PRAGMA journal_mode=WAL")
        except sqlite3.DatabaseError:
            pass
        return con

    def _ensure_schema(self) -> None:
        with self._lock:
            con = self._connect()
            try:
                for statement in DDL_V1:
                    con.execute(statement)
                self._install_fts(con)
                con.execute(f"PRAGMA user_version = {EMBEDDED_SCHEMA_VERSION}")
                con.commit()
                self._ready = True
            finally:
                con.close()

    def _install_fts(self, con: sqlite3.Connection) -> None:
        """Try trigram, then plain, then give up and record the degradation."""
        for variant in FTS_VARIANTS:
            try:
                for statement in variant:
                    con.execute(statement)
                for statement in TRIGGERS:
                    con.execute(statement)
                # A rebuild is cheap on an empty store and repairs a store whose
                # triggers were installed after rows already existed.
                con.execute("INSERT INTO memory_records_fts(memory_records_fts) VALUES ('rebuild')")
                con.execute("INSERT INTO memory_records_fts_zh(memory_records_fts_zh) VALUES ('rebuild')")
                con.commit()
                self._fts_mode = "trigram" if "trigram" in variant[0] else "unicode61"
                return
            except sqlite3.DatabaseError:
                con.rollback()
                continue
        self._fts_mode = "unavailable"

    @property
    def fts_mode(self) -> str:
        return self._fts_mode

    # ------------------------------------------------------------------ logging
    def _log(self, action: str, memory_id: str, **fields: Any) -> None:
        if self.audit is None:
            return
        try:
            self.audit.append(action, memory_id=memory_id, **fields)
        except Exception:  # pragma: no cover - audit must never break a write
            pass

    def _audit_row(
        self, con: sqlite3.Connection, memory_id: str, action: str, detail: Dict[str, Any]
    ) -> None:
        con.execute(
            "INSERT INTO memory_audit_logs (id, memory_id, action, actor, detail_json, created_at)"
            " VALUES (?,?,?,?,?,?)",
            (
                uuid.uuid4().hex,
                memory_id,
                action,
                "desktop",
                json.dumps(detail, ensure_ascii=False, default=str)[:4000],
                utc_now(),
            ),
        )

    # -------------------------------------------------------------------- reads
    @staticmethod
    def _row_to_item(row: sqlite3.Row) -> Dict[str, Any]:
        metadata: Any = None
        raw_meta = row["metadata_json"] if "metadata_json" in row.keys() else None
        if raw_meta:
            try:
                metadata = json.loads(raw_meta)
            except (TypeError, ValueError):
                metadata = None
        return {
            "id": row["id"],
            "memory_type": row["memory_type"],
            "content": row["content"],
            "summary": row["summary"],
            "importance": float(row["importance"] or 0.0),
            "confidence": float(row["confidence"] or 0.0),
            "status": row["status"],
            "source_id": row["source_id"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
            "accessed_at": row["accessed_at"],
            "expires_at": row["expires_at"],
            "metadata": metadata,
            "forgotten_at": row["forgotten_at"],
            "forget_reason": row["forget_reason"],
            "merged_into": row["merged_into"],
            "sync_seq": int(row["sync_seq"] or 0),
        }

    def status(self) -> Dict[str, Any]:
        with self._lock:
            con = self._connect()
            try:
                total = int(con.execute("SELECT COUNT(*) FROM memory_records").fetchone()[0])
                active = int(
                    con.execute(
                        "SELECT COUNT(*) FROM memory_records WHERE status = 'ACTIVE'"
                    ).fetchone()[0]
                )
                last = con.execute(
                    "SELECT value FROM jme_sync_state WHERE key = 'last_sync_at'"
                ).fetchone()
            finally:
                con.close()
        return {
            "mode": "local_desktop",
            "connected": True,
            "backend": "embedded",
            "db_path": str(self.path),
            "schema_version": EMBEDDED_SCHEMA_VERSION,
            "fts": self._fts_mode,
            "memory_count": total,
            "active_count": active,
            "last_sync_at": last["value"] if last else None,
        }

    def get(self, memory_id: str) -> Dict[str, Any]:
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(
                    "SELECT * FROM memory_records WHERE id = ?", (memory_id,)
                ).fetchone()
            finally:
                con.close()
        if row is None:
            raise NotFound("memory_not_found", "记忆不存在")
        return self._row_to_item(row)

    def search(
        self,
        query: str,
        *,
        limit: int = DEFAULT_LIMIT,
        offset: int = 0,
        memory_type: Optional[str] = None,
        status: Optional[str] = "ACTIVE",
    ) -> Dict[str, Any]:
        text = (query or "").strip()
        limit = clamp_int(limit, DEFAULT_LIMIT, 1, MAX_LIMIT)
        offset = clamp_int(offset, 0, 0, 1_000_000)
        if not text:
            return self.list_items(
                limit=limit, offset=offset, memory_type=memory_type, status=status
            )
        wanted_type = _norm_type(memory_type) if memory_type else None
        wanted_status = _norm_status(status) if status else None

        degraded = False
        with self._lock:
            con = self._connect()
            try:
                rows, total = self._fts_query(
                    con, text, limit, offset, wanted_type, wanted_status
                )
                if rows is None or (total == 0 and self._fts_mode != "unavailable"):
                    # Two independent fallbacks, in order of precision:
                    #  1. OR the bigrams — a whole question should still find a
                    #     memory that shares its topic;
                    #  2. LIKE scan — only when no FTS index exists at all.
                    relaxed = self._fts_query(
                        con, text, limit, offset, wanted_type, wanted_status, operator="OR"
                    )
                    if relaxed[0]:
                        degraded = True
                        rows, total = relaxed
                    elif self._fts_mode == "unavailable":
                        degraded = True
                        rows, total = self._like_query(
                            con, text, limit, offset, wanted_type, wanted_status
                        )
                    else:
                        rows, total = [], 0
            finally:
                con.close()
        return {
            "data": [self._row_to_item(row) for row in rows],
            "meta": {"limit": limit, "offset": offset, "total": total},
            "degraded_to_fts": degraded,
            "fts": self._fts_mode,
        }

    def _fts_query(
        self,
        con: sqlite3.Connection,
        text: str,
        limit: int,
        offset: int,
        memory_type: Optional[str],
        status: Optional[str],
        operator: str = "AND",
    ) -> Tuple[Optional[List[sqlite3.Row]], int]:
        """``None`` means "this store has no usable FTS index"; ``([], 0)`` means
        "the index is fine and nothing matched", which is a different answer."""
        if self._fts_mode == "unavailable":
            return None, 0
        cleaned = strip_query_fillers(text)
        expression = build_match_expression(cleaned or text, operator)
        if not expression:
            return [], 0
        params: List[Any] = [expression]
        extra = ""
        if memory_type:
            extra += " AND m.memory_type = ?"
            params.append(memory_type)
        if status:
            extra += " AND m.status = ?"
            params.append(status)
        try:
            count_sql = (
                "SELECT COUNT(*) FROM memory_records_fts_zh JOIN memory_records m"
                " ON m.rowid = memory_records_fts_zh.rowid"
                " WHERE memory_records_fts_zh MATCH ?" + extra
            )
            total = int(con.execute(count_sql, params).fetchone()[0])
            rows_sql = (
                "SELECT m.* FROM memory_records_fts_zh JOIN memory_records m"
                " ON m.rowid = memory_records_fts_zh.rowid"
                " WHERE memory_records_fts_zh MATCH ?" + extra
                + " ORDER BY bm25(memory_records_fts_zh) LIMIT ? OFFSET ?"
            )
            rows = con.execute(rows_sql, [*params, limit, offset]).fetchall()
            return list(rows), total
        except sqlite3.DatabaseError:
            # A malformed MATCH must degrade, not 500.
            return [], 0

    def _like_query(
        self,
        con: sqlite3.Connection,
        text: str,
        limit: int,
        offset: int,
        memory_type: Optional[str],
        status: Optional[str],
    ) -> Tuple[List[sqlite3.Row], int]:
        pattern = f"%{text}%"
        where = ["content LIKE ?"]
        params: List[Any] = [pattern]
        if memory_type:
            where.append("memory_type = ?")
            params.append(memory_type)
        if status:
            where.append("status = ?")
            params.append(status)
        clause = " AND ".join(where)
        total = int(
            con.execute(f"SELECT COUNT(*) FROM memory_records WHERE {clause}", params).fetchone()[0]
        )
        rows = con.execute(
            f"SELECT * FROM memory_records WHERE {clause}"
            " ORDER BY importance DESC, updated_at DESC LIMIT ? OFFSET ?",
            [*params, limit, offset],
        ).fetchall()
        return list(rows), total

    def list_items(
        self,
        *,
        limit: int = DEFAULT_LIMIT,
        offset: int = 0,
        memory_type: Optional[str] = None,
        status: Optional[str] = None,
        since_seq: Optional[int] = None,
    ) -> Dict[str, Any]:
        limit = clamp_int(limit, DEFAULT_LIMIT, 1, MAX_LIMIT)
        offset = clamp_int(offset, 0, 0, 1_000_000)
        where: List[str] = []
        params: List[Any] = []
        if memory_type:
            where.append("memory_type = ?")
            params.append(_norm_type(memory_type))
        if status:
            where.append("status = ?")
            params.append(_norm_status(status))
        if since_seq is not None:
            where.append("sync_seq > ?")
            params.append(clamp_int(since_seq, 0, 0, 2**62))
        clause = f" WHERE {' AND '.join(where)}" if where else ""
        with self._lock:
            con = self._connect()
            try:
                total = int(
                    con.execute(
                        f"SELECT COUNT(*) FROM memory_records{clause}", params
                    ).fetchone()[0]
                )
                rows = con.execute(
                    f"SELECT * FROM memory_records{clause}"
                    " ORDER BY updated_at DESC, id ASC LIMIT ? OFFSET ?",
                    [*params, limit, offset],
                ).fetchall()
            finally:
                con.close()
        return {
            "data": [self._row_to_item(row) for row in rows],
            "meta": {"limit": limit, "offset": offset, "total": total},
        }

    # ------------------------------------------------------------------- writes
    def _next_seq(self, con: sqlite3.Connection) -> int:
        row = con.execute("SELECT COALESCE(MAX(sync_seq), 0) FROM memory_records").fetchone()
        return int(row[0] or 0) + 1

    def create(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        body = payload or {}
        unknown = set(body) - set(WRITABLE_COLUMNS) - {"id", "created_at", "updated_at"}
        if unknown:
            raise BadRequest("invalid_request", f"不支持字段: {sorted(unknown)}")
        content = _norm_text(body.get("content"), "content", MAX_CONTENT, required=True)
        memory_type = _norm_type(body.get("memory_type") or "SEMANTIC")
        summary = _norm_text(body.get("summary"), "summary", MAX_SUMMARY)
        importance = _norm_float(body.get("importance"), "importance", 5.0, 0.0, 10.0)
        confidence = _norm_float(body.get("confidence"), "confidence", 0.5, 0.0, 1.0)
        status = _norm_status(body.get("status") or "ACTIVE")
        memory_id = str(body.get("id") or "").strip() or new_memory_id()
        if len(memory_id) > 128:
            raise BadRequest("invalid_request", "id 过长")
        now = utc_now()
        metadata = body.get("metadata_json")
        if metadata is not None and not isinstance(metadata, str):
            metadata = json.dumps(metadata, ensure_ascii=False)
        with self._lock:
            con = self._connect()
            try:
                exists = con.execute(
                    "SELECT 1 FROM memory_records WHERE id = ?", (memory_id,)
                ).fetchone()
                if exists is not None:
                    raise ApiError(409, "memory_exists", "同 id 的记忆已存在")
                con.execute(
                    "INSERT INTO memory_records (id, memory_type, content, summary, importance,"
                    " confidence, status, source_id, created_at, updated_at, expires_at,"
                    " metadata_json, search_text, content_hash, sync_seq)"
                    " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (
                        memory_id,
                        memory_type,
                        content,
                        summary,
                        importance,
                        confidence,
                        status,
                        body.get("source_id"),
                        now,
                        now,
                        body.get("expires_at"),
                        metadata,
                        segment_text(content, summary),
                        content_hash(content),
                        self._next_seq(con),
                    ),
                )
                self._audit_row(
                    con,
                    memory_id,
                    "create",
                    {"memory_type": memory_type, "content_length": len(content)},
                )
                con.commit()
                row = con.execute(
                    "SELECT * FROM memory_records WHERE id = ?", (memory_id,)
                ).fetchone()
            finally:
                con.close()
        self._log("memory.create", memory_id, memory_type=memory_type, content_length=len(content))
        return self._row_to_item(row)

    def update(self, memory_id: str, patch: Dict[str, Any]) -> Dict[str, Any]:
        body = patch or {}
        unknown = set(body) - set(WRITABLE_COLUMNS) - {"accessed_at"}
        if unknown:
            raise BadRequest("invalid_request", f"不支持字段: {sorted(unknown)}")
        assignments: List[str] = []
        params: List[Any] = []
        if "content" in body:
            content = _norm_text(body.get("content"), "content", MAX_CONTENT, required=True)
            summary_value = body.get("summary")
            if summary_value is None:
                with self._lock:
                    con = self._connect()
                    try:
                        existing = con.execute(
                            "SELECT summary FROM memory_records WHERE id = ?", (memory_id,)
                        ).fetchone()
                    finally:
                        con.close()
                summary_value = existing["summary"] if existing else None
            summary = _norm_text(summary_value, "summary", MAX_SUMMARY)
            assignments += ["content = ?", "search_text = ?", "content_hash = ?"]
            params += [content, segment_text(content, summary), content_hash(content)]
        if "memory_type" in body:
            assignments.append("memory_type = ?")
            params.append(_norm_type(body.get("memory_type")))
        if "summary" in body and "content" not in body:
            summary = _norm_text(body.get("summary"), "summary", MAX_SUMMARY)
            assignments.append("summary = ?")
            params.append(summary)
            with self._lock:
                con = self._connect()
                try:
                    row = con.execute(
                        "SELECT content FROM memory_records WHERE id = ?", (memory_id,)
                    ).fetchone()
                finally:
                    con.close()
            if row is not None:
                assignments.append("search_text = ?")
                params.append(segment_text(row["content"], summary))
        if "importance" in body:
            assignments.append("importance = ?")
            params.append(_norm_float(body.get("importance"), "importance", 5.0, 0.0, 10.0))
        if "confidence" in body:
            assignments.append("confidence = ?")
            params.append(_norm_float(body.get("confidence"), "confidence", 0.5, 0.0, 1.0))
        if "status" in body:
            assignments.append("status = ?")
            params.append(_norm_status(body.get("status")))
        if "expires_at" in body:
            assignments.append("expires_at = ?")
            params.append(body.get("expires_at"))
        if "metadata_json" in body:
            metadata = body.get("metadata_json")
            if metadata is not None and not isinstance(metadata, str):
                metadata = json.dumps(metadata, ensure_ascii=False)
            assignments.append("metadata_json = ?")
            params.append(metadata)
        if "accessed_at" in body:
            assignments.append("accessed_at = ?")
            params.append(body.get("accessed_at"))
        if not assignments:
            return self.get(memory_id)

        assignments.append("updated_at = ?")
        params.append(utc_now())
        with self._lock:
            con = self._connect()
            try:
                exists = con.execute(
                    "SELECT 1 FROM memory_records WHERE id = ?", (memory_id,)
                ).fetchone()
                if exists is None:
                    raise NotFound("memory_not_found", "记忆不存在")
                params.append(self._next_seq(con))
                assignments.append("sync_seq = ?")
                params.append(memory_id)
                con.execute(
                    f"UPDATE memory_records SET {', '.join(assignments)} WHERE id = ?", params
                )
                self._audit_row(
                    con,
                    memory_id,
                    "update",
                    {"fields": sorted(k for k in body if k != "content"), "content_changed": "content" in body},
                )
                con.commit()
                row = con.execute(
                    "SELECT * FROM memory_records WHERE id = ?", (memory_id,)
                ).fetchone()
            finally:
                con.close()
        self._log("memory.update", memory_id, fields=sorted(body))
        return self._row_to_item(row)

    def delete(self, memory_id: str, reason: Optional[str] = None, hard: bool = False) -> Dict[str, Any]:
        """Soft-forget by default (JME keeps history); ``hard`` drops the row."""
        now = utc_now()
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(
                    "SELECT * FROM memory_records WHERE id = ?", (memory_id,)
                ).fetchone()
                if row is None:
                    raise NotFound("memory_not_found", "记忆不存在")
                if hard:
                    con.execute("DELETE FROM memory_records WHERE id = ?", (memory_id,))
                else:
                    con.execute(
                        "UPDATE memory_records SET status = 'FORGOTTEN', forgotten_at = ?,"
                        " forget_reason = ?, updated_at = ?, sync_seq = ? WHERE id = ?",
                        (now, reason, now, self._next_seq(con), memory_id),
                    )
                self._audit_row(
                    con, memory_id, "delete", {"hard": hard, "reason": reason or ""}
                )
                con.commit()
            finally:
                con.close()
        self._log("memory.delete", memory_id, hard=hard)
        return {"deleted": True, "hard": hard, "id": memory_id}

    # --------------------------------------------------------------------- sync
    def apply_sync_batch(self, records: Sequence[Dict[str, Any]]) -> Dict[str, Any]:
        """Idempotent last-write-wins upsert of phone-side offline changes.

        Identity is ``(id, content_hash)``; ordering is the record's own
        ``updated_at`` (ISO-8601, so lexical comparison is chronological). A
        replay of the same batch therefore changes nothing and reports
        ``unchanged`` — which is what makes the phone's retry loop safe.
        """
        if not isinstance(records, (list, tuple)):
            raise BadRequest("invalid_request", "records 必须是数组")
        if len(records) > MAX_BATCH:
            raise BadRequest("invalid_request", f"单批最多 {MAX_BATCH} 条")
        inserted = updated = unchanged = skipped = 0
        errors: List[str] = []
        now = utc_now()
        with self._lock:
            con = self._connect()
            try:
                for raw in records:
                    if not isinstance(raw, dict):
                        skipped += 1
                        continue
                    memory_id = str(raw.get("id") or "").strip()
                    if not memory_id or len(memory_id) > 128:
                        skipped += 1
                        continue
                    deleted = bool(raw.get("deleted"))
                    incoming_at = str(raw.get("updated_at") or now)
                    existing = con.execute(
                        "SELECT * FROM memory_records WHERE id = ?", (memory_id,)
                    ).fetchone()
                    try:
                        if deleted:
                            if existing is None:
                                unchanged += 1
                                continue
                            con.execute(
                                "UPDATE memory_records SET status = 'FORGOTTEN', forgotten_at = ?,"
                                " updated_at = ?, sync_seq = ? WHERE id = ?",
                                (incoming_at, incoming_at, self._next_seq(con), memory_id),
                            )
                            updated += 1
                            continue
                        content = str(raw.get("content") or "")
                        if not content.strip():
                            skipped += 1
                            continue
                        summary = raw.get("summary")
                        summary_text = str(summary) if summary is not None else None
                        digest = content_hash(content)
                        if existing is not None:
                            same_body = existing["content_hash"] == digest
                            local_is_newer = str(existing["updated_at"]) > incoming_at
                            if same_body and str(existing["status"]) == "FORGOTTEN":
                                unchanged += 1
                                continue
                            if same_body and not local_is_newer:
                                unchanged += 1
                                continue
                            if local_is_newer:
                                unchanged += 1
                                continue
                            con.execute(
                                "UPDATE memory_records SET content = ?, summary = ?,"
                                " memory_type = ?, importance = ?, confidence = ?, status = ?,"
                                " search_text = ?, content_hash = ?, updated_at = ?, sync_seq = ?"
                                " WHERE id = ?",
                                (
                                    content,
                                    summary_text,
                                    _norm_type(raw.get("memory_type") or existing["memory_type"]),
                                    _norm_float(raw.get("importance"), "importance", 5.0, 0.0, 10.0),
                                    _norm_float(raw.get("confidence"), "confidence", 0.5, 0.0, 1.0),
                                    _norm_status(raw.get("status") or "ACTIVE"),
                                    segment_text(content, summary_text),
                                    digest,
                                    incoming_at,
                                    self._next_seq(con),
                                    memory_id,
                                ),
                            )
                            updated += 1
                        else:
                            con.execute(
                                "INSERT INTO memory_records (id, memory_type, content, summary,"
                                " importance, confidence, status, created_at, updated_at,"
                                " search_text, content_hash, sync_seq)"
                                " VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                                (
                                    memory_id,
                                    _norm_type(raw.get("memory_type") or "SEMANTIC"),
                                    content,
                                    summary_text,
                                    _norm_float(raw.get("importance"), "importance", 5.0, 0.0, 10.0),
                                    _norm_float(raw.get("confidence"), "confidence", 0.5, 0.0, 1.0),
                                    _norm_status(raw.get("status") or "ACTIVE"),
                                    str(raw.get("created_at") or incoming_at),
                                    incoming_at,
                                    segment_text(content, summary_text),
                                    digest,
                                    self._next_seq(con),
                                ),
                            )
                            inserted += 1
                    except ApiError as exc:
                        skipped += 1
                        errors.append(f"{memory_id}: {exc.code}")
                con.execute(
                    "INSERT INTO jme_sync_state (key, value, updated_at) VALUES ('last_sync_at', ?, ?)"
                    " ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
                    (now, now),
                )
                con.commit()
            finally:
                con.close()
        self._log(
            "memory.sync",
            "*",
            inserted=inserted,
            updated=updated,
            unchanged=unchanged,
            skipped=skipped,
        )
        return {
            "inserted": inserted,
            "updated": updated,
            "unchanged": unchanged,
            "skipped": skipped,
            "errors": errors[:20],
            "synced_at": now,
        }

    # ------------------------------------------------------------------ auditing
    def recent_audit(self, limit: int = 50) -> List[Dict[str, Any]]:
        """Newest-first mutation log, redacted by construction (no content copied)."""
        limit = clamp_int(limit, 50, 1, 500)
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(
                    "SELECT id, memory_id, action, actor, detail_json, created_at"
                    " FROM memory_audit_logs ORDER BY created_at DESC, id DESC LIMIT ?",
                    (limit,),
                ).fetchall()
            finally:
                con.close()
        out: List[Dict[str, Any]] = []
        for row in rows:
            detail: Any = None
            if row["detail_json"]:
                try:
                    detail = json.loads(row["detail_json"])
                except (TypeError, ValueError):
                    detail = None
            out.append(
                {
                    "id": row["id"],
                    "memory_id": row["memory_id"],
                    "action": row["action"],
                    "actor": row["actor"],
                    "detail": detail,
                    "created_at": row["created_at"],
                }
            )
        return out

    # --------------------------------------------------------------------- sync
    def pending_sync_count(self) -> int:
        """Records the phone has not pulled yet.

        The desktop is the authority, so this is *what the phone has not fetched
        yet*: ``acknowledge_pull`` writes the watermark that ``POST /jme/sync``
        advances. With no watermark the answer is "everything", never a
        reassuring zero.
        """
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(
                    "SELECT value FROM jme_sync_state WHERE key = 'pull_watermark'"
                ).fetchone()
                watermark = 0
                if row is not None:
                    try:
                        watermark = int(row["value"] or 0)
                    except (TypeError, ValueError):
                        watermark = 0
                pending = con.execute(
                    "SELECT COUNT(*) FROM memory_records WHERE sync_seq > ?", (watermark,)
                ).fetchone()[0]
            except sqlite3.DatabaseError:
                return 0
            finally:
                con.close()
        return int(pending or 0)

    def acknowledge_pull(self, watermark: int) -> None:
        """Mark everything up to ``watermark`` as delivered to the phone."""
        now = utc_now()
        with self._lock:
            con = self._connect()
            try:
                con.execute(
                    "INSERT INTO jme_sync_state (key, value, updated_at)"
                    " VALUES ('pull_watermark', ?, ?)"
                    " ON CONFLICT(key) DO UPDATE SET value = excluded.value,"
                    " updated_at = excluded.updated_at",
                    (str(int(watermark)), now),
                )
                con.commit()
            finally:
                con.close()

    # ------------------------------------------------------------------- import
    def preview_import(self, source_path: Path) -> Dict[str, Any]:
        """Dry run that also reports the source's own health, for the UI."""
        report = self.import_from_jme(source_path, dry_run=True)
        report["source_stats"] = self._source_stats(Path(source_path).expanduser())
        return report

    @staticmethod
    def _source_stats(source: Path) -> Dict[str, Any]:
        try:
            con = EmbeddedJme._open_readonly(source)
        except ApiError as exc:
            return {"readable": False, "reason": exc.code}
        try:
            total = int(
                con.execute("SELECT COUNT(*) FROM memory_records").fetchone()[0]
            )
            applied: List[int] = []
            tables = {
                row[0]
                for row in con.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'table'"
                ).fetchall()
            }
            if "schema_migrations" in tables:
                applied = [
                    int(row[0])
                    for row in con.execute(
                        "SELECT version FROM schema_migrations ORDER BY version"
                    ).fetchall()
                ]
        except sqlite3.DatabaseError:
            return {"readable": False, "reason": "schema_unexpected"}
        finally:
            con.close()
        return {
            "readable": True,
            "size_bytes": source.stat().st_size if source.is_file() else 0,
            "total": total,
            "schema_versions": applied,
            "jme_schema_v6": (6 in applied) if applied else None,
        }

    def import_from_jme(self, source_path: Path, *, dry_run: bool = False) -> Dict[str, Any]:
        """Idempotently copy memories out of a real JME database.

        The source is opened **read-only** (``mode=ro``, ``immutable=1`` fallback)
        and only ``memory_records`` is read. A source that is missing, locked, or
        not a JME database yields a typed error instead of a partial import.
        """
        source = Path(source_path).expanduser()
        report = ImportReport(source=str(source), fts=self._fts_mode)
        if not source.is_file():
            raise BadRequest("source_missing", f"找不到旧 JME 数据库: {source}")

        src = self._open_readonly(source)
        try:
            tables = {
                row[0]
                for row in src.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'table'"
                ).fetchall()
            }
            if "memory_records" not in tables:
                raise BadRequest("source_invalid", "该数据库没有 memory_records 表，不像 JME 数据库")
            available = {
                row[1] for row in src.execute("PRAGMA table_info(memory_records)").fetchall()
            }
            wanted = [
                "id",
                "memory_type",
                "content",
                "summary",
                "importance",
                "confidence",
                "status",
                "source_id",
                "created_at",
                "updated_at",
                "expires_at",
                "metadata_json",
                "forgotten_at",
                "forget_reason",
                "merged_into",
                "source_candidate_id",
            ]
            columns = [column for column in wanted if column in available]
            if "id" not in columns or "content" not in columns:
                raise BadRequest("source_invalid", "memory_records 缺少 id/content 列")
            rows = src.execute(
                f"SELECT {', '.join(columns)} FROM memory_records LIMIT {MAX_IMPORT_ROWS}"
            ).fetchall()
            # ``memory_records.source_id`` is a real foreign key in this store too,
            # so the referenced rows have to come across as well or every imported
            # memory with a source would be rejected by SQLite.
            source_rows: List[sqlite3.Row] = []
            if "memory_sources" in tables:
                source_rows = src.execute(
                    "SELECT id, source_type, source_name, uri, created_at, updated_at"
                    " FROM memory_sources LIMIT ?",
                    (MAX_IMPORT_ROWS,),
                ).fetchall()
        finally:
            src.close()

        with self._lock:
            con = self._connect()
            try:
                for source_row in source_rows:
                    con.execute(
                        "INSERT INTO memory_sources (id, source_type, source_name, uri,"
                        " created_at, updated_at) VALUES (?,?,?,?,?,?)"
                        " ON CONFLICT(id) DO NOTHING",
                        (
                            source_row["id"],
                            source_row["source_type"],
                            source_row["source_name"],
                            source_row["uri"],
                            source_row["created_at"],
                            source_row["updated_at"],
                        ),
                    )
                for row in rows:
                    report.scanned += 1
                    record = {column: row[column] for column in columns if column in row.keys()}
                    memory_id = str(record.get("id") or "").strip()
                    content = str(record.get("content") or "")
                    if not memory_id or not content.strip():
                        report.skipped += 1
                        continue
                    digest = content_hash(content)
                    existing = con.execute(
                        "SELECT content_hash, updated_at FROM memory_records WHERE id = ?",
                        (memory_id,),
                    ).fetchone()
                    if existing is not None and existing["content_hash"] == digest:
                        report.unchanged += 1
                        continue
                    if dry_run:
                        if existing is None:
                            report.inserted += 1
                        else:
                            report.updated += 1
                        continue
                    summary = record.get("summary")
                    summary_text = str(summary) if summary is not None else None
                    created_at = str(record.get("created_at") or utc_now())
                    updated_at = str(record.get("updated_at") or created_at)
                    metadata = record.get("metadata_json")
                    if metadata is not None and not isinstance(metadata, str):
                        metadata = json.dumps(metadata, ensure_ascii=False, default=str)
                    if existing is None:
                        con.execute(
                            "INSERT INTO memory_records (id, memory_type, content, summary,"
                            " importance, confidence, status, source_id, created_at, updated_at,"
                            " expires_at, metadata_json, search_text, content_hash, sync_seq,"
                            " forgotten_at, forget_reason, merged_into, source_candidate_id)"
                            " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                            (
                                memory_id,
                                str(record.get("memory_type") or "SEMANTIC"),
                                content,
                                summary_text,
                                float(record.get("importance") or 5.0),
                                float(record.get("confidence") or 0.5),
                                str(record.get("status") or "ACTIVE"),
                                record.get("source_id"),
                                created_at,
                                updated_at,
                                record.get("expires_at"),
                                metadata,
                                segment_text(content, summary_text),
                                digest,
                                self._next_seq(con),
                                record.get("forgotten_at"),
                                record.get("forget_reason"),
                                record.get("merged_into"),
                                record.get("source_candidate_id"),
                            ),
                        )
                        report.inserted += 1
                    else:
                        con.execute(
                            "UPDATE memory_records SET content = ?, summary = ?,"
                            " memory_type = ?, importance = ?, confidence = ?, status = ?,"
                            " updated_at = ?, search_text = ?, content_hash = ?, sync_seq = ?"
                            " WHERE id = ?",
                            (
                                content,
                                summary_text,
                                str(record.get("memory_type") or "SEMANTIC"),
                                float(record.get("importance") or 5.0),
                                float(record.get("confidence") or 0.5),
                                str(record.get("status") or "ACTIVE"),
                                updated_at,
                                segment_text(content, summary_text),
                                digest,
                                self._next_seq(con),
                                memory_id,
                            ),
                        )
                        report.updated += 1
                if not dry_run:
                    self._audit_row(
                        con,
                        "*",
                        "import",
                        {
                            "source": str(source),
                            "inserted": report.inserted,
                            "updated": report.updated,
                        },
                    )
                    con.commit()
                else:
                    con.rollback()
            finally:
                con.close()
        self._log(
            "memory.import",
            "*",
            source=str(source),
            inserted=report.inserted,
            updated=report.updated,
            dry_run=dry_run,
        )
        payload = report.to_dict()
        payload["dry_run"] = dry_run
        return payload

    def jkg_overview(self) -> Dict[str, Any]:
        """Return a read-only JKG overview derived from the embedded store.

        When graph extraction tables (``jkg_nodes`` / ``jkg_edges``) are not
        present yet, returns zero counts with ``enabled: True`` instead of
        raising an error.
        """
        entity_counts: Dict[str, int] = {"PERSON": 0, "PROJECT": 0, "EVENT": 0}
        node_count = 0
        edge_count = 0
        source_count = 0
        graph_ready = False

        with self._lock:
            con = self._connect()
            try:
                memory_count = int(
                    con.execute("SELECT COUNT(*) FROM memory_records").fetchone()[0]
                )
                active_memory_count = int(
                    con.execute(
                        "SELECT COUNT(*) FROM memory_records WHERE status = 'ACTIVE'"
                    ).fetchone()[0]
                )
                max_updated_row = con.execute(
                    "SELECT MAX(updated_at) FROM memory_records"
                ).fetchone()
                last_sync_row = con.execute(
                    "SELECT value FROM jme_sync_state WHERE key = 'last_sync_at'"
                ).fetchone()
                updated_at = (
                    (max_updated_row[0] if max_updated_row and max_updated_row[0] else None)
                    or (last_sync_row["value"] if last_sync_row else None)
                )

                tables = {
                    row["name"]
                    for row in con.execute(
                        "SELECT name FROM sqlite_master WHERE type = 'table' "
                        "AND name IN ('jkg_nodes', 'jkg_edges', 'jkg_sources')"
                    ).fetchall()
                }
                graph_ready = "jkg_nodes" in tables and "jkg_edges" in tables

                if "jkg_nodes" in tables:
                    cols = {
                        row["name"]
                        for row in con.execute("PRAGMA table_info(jkg_nodes)").fetchall()
                    }
                    if "status" in cols:
                        node_count = int(
                            con.execute(
                                "SELECT COUNT(*) FROM jkg_nodes WHERE status = 'ACTIVE'"
                            ).fetchone()[0]
                        )
                    else:
                        node_count = int(
                            con.execute("SELECT COUNT(*) FROM jkg_nodes").fetchone()[0]
                        )
                    if "entity_type" in cols:
                        where = "WHERE status = 'ACTIVE'" if "status" in cols else ""
                        for row in con.execute(
                            f"SELECT entity_type, COUNT(*) AS cnt FROM jkg_nodes {where} GROUP BY entity_type"
                        ).fetchall():
                            etype = str(row["entity_type"] or "").upper()
                            if etype in entity_counts:
                                entity_counts[etype] = int(row["cnt"] or 0)

                if "jkg_edges" in tables:
                    cols = {
                        row["name"]
                        for row in con.execute("PRAGMA table_info(jkg_edges)").fetchall()
                    }
                    if "status" in cols:
                        edge_count = int(
                            con.execute(
                                "SELECT COUNT(*) FROM jkg_edges WHERE status = 'ACTIVE'"
                            ).fetchone()[0]
                        )
                    else:
                        edge_count = int(
                            con.execute("SELECT COUNT(*) FROM jkg_edges").fetchone()[0]
                        )

                if "jkg_sources" in tables:
                    source_count = int(
                        con.execute("SELECT COUNT(*) FROM jkg_sources").fetchone()[0]
                    )
            finally:
                con.close()

        return {
            "enabled": True,
            "state": "ready",
            "status": "ready" if graph_ready else "not_extracted",
            "node_count": node_count,
            "edge_count": edge_count,
            "memory_count": memory_count,
            "active_memory_count": active_memory_count,
            "source_count": source_count,
            "entity_counts": entity_counts,
            "updated_at": updated_at,
        }

    @staticmethod
    def _open_readonly(source: Path) -> sqlite3.Connection:
        """Open a foreign database without giving SQLite *any* way to write it."""
        errors: List[str] = []
        for uri in (
            read_only_uri(source),
            f"{read_only_uri(source)}&immutable=1",
            f"file:{Path(source).expanduser().as_posix()}?mode=ro",
        ):
            try:
                con = sqlite3.connect(uri, uri=True, timeout=5.0)
                con.row_factory = sqlite3.Row
                con.execute("SELECT 1 FROM sqlite_master LIMIT 1").fetchone()
                return con
            except sqlite3.DatabaseError as exc:
                errors.append(str(exc))
                continue
        raise BadRequest("source_unreadable", f"无法只读打开 {source}: {errors[-1] if errors else '未知错误'}")


__all__ = [
    "EmbeddedJme",
    "ImportReport",
    "EMBEDDED_SCHEMA_VERSION",
    "MEMORY_TYPES",
    "MEMORY_STATUSES",
    "segment_text",
    "content_hash",
    "utc_now",
    "new_memory_id",
]
