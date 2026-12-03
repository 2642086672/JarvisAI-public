"""JMR-HISTORICAL-CLEANUP-01 Stage 0/1: read-only re-verification.

STRICTLY READ-ONLY. Opens SQLite with mode=ro, issues SELECT/PRAGMA only, and
never calls a write endpoint. Produces:

    deliverables/analysis/cleanup01-precheck.json   full proposal + source data
    deliverables/analysis/cleanup01-memory-before.json  every memory_records row
"""
from __future__ import annotations

import hashlib
import json
import os
import sqlite3
from typing import Any, Dict, List, Optional

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DB = os.path.join(ROOT, "jme", "data", "jme.db")
OUT_DIR = os.path.join(ROOT, "deliverables", "analysis")
OUT = os.path.join(OUT_DIR, "cleanup01-precheck.json")
MEM_BEFORE = os.path.join(OUT_DIR, "cleanup01-memory-before.json")

PROTECTED_ID = "jmr-CONFLICT-7605dbde9359b9ed"
EXPECTED_TOTAL = 62


def sha256_text(value: str) -> str:
    return hashlib.sha256((value or "").encode("utf-8")).hexdigest()


def load_json(raw: Optional[str]) -> Dict[str, Any]:
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
    except (TypeError, ValueError):
        return {}
    return parsed if isinstance(parsed, dict) else {}


def connect() -> sqlite3.Connection:
    uri = "file:" + DB.replace("\\", "/") + "?mode=ro"
    con = sqlite3.connect(uri, uri=True, timeout=15)
    con.row_factory = sqlite3.Row
    return con


def main() -> None:
    con = connect()
    cur = con.cursor()

    schema_max = cur.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0]
    tables = [
        row[0]
        for row in cur.execute(
            "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
        ).fetchall()
    ]

    counts = {
        "schema_max_version": schema_max,
        "memory_records": {
            row[0]: row[1]
            for row in cur.execute(
                "SELECT status, COUNT(*) FROM memory_records GROUP BY status"
            )
        },
        "memory_corrections": {
            row[0]: row[1]
            for row in cur.execute(
                "SELECT status, COUNT(*) FROM memory_corrections GROUP BY status"
            )
        },
        "memory_candidates": {
            row[0]: row[1]
            for row in cur.execute(
                "SELECT status, COUNT(*) FROM memory_candidates GROUP BY status"
            )
        },
        "memory_summaries": {
            row[0]: row[1]
            for row in cur.execute(
                "SELECT status, COUNT(*) FROM memory_summaries GROUP BY status"
            )
        },
        "memory_merges": {
            row[0]: row[1]
            for row in cur.execute(
                "SELECT status, COUNT(*) FROM memory_merges GROUP BY status"
            )
        },
        "p1_tasks": cur.execute("SELECT COUNT(*) FROM p1_tasks").fetchone()[0]
        if "p1_tasks" in tables
        else None,
    }

    # Full authoritative memory snapshot for the invariance proof.
    memory_rows = cur.execute(
        "SELECT id, memory_type, content, summary, status, created_at, updated_at, "
        "merged_into, forgotten_at, source_candidate_id, metadata_json "
        "FROM memory_records ORDER BY id"
    ).fetchall()
    memory_snapshot: List[Dict[str, Any]] = [
        {
            "id": row["id"],
            "memory_type": row["memory_type"],
            "content": row["content"],
            "content_sha256": sha256_text(row["content"]),
            "summary": row["summary"],
            "status": row["status"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
            "merged_into": row["merged_into"],
            "forgotten_at": row["forgotten_at"],
            "source_candidate_id": row["source_candidate_id"],
            "metadata_json": row["metadata_json"],
        }
        for row in memory_rows
    ]

    # Correction rows: all of them, so we can prove only the 62 changed.
    correction_rows = cur.execute(
        "SELECT * FROM memory_corrections ORDER BY created_at, id"
    ).fetchall()

    proposals: List[Dict[str, Any]] = []
    for row in correction_rows:
        rowd = dict(row)
        meta = load_json(rowd.get("metadata_json"))
        before = load_json(rowd.get("before_state_json"))
        after = load_json(rowd.get("after_state_json"))
        source_ids = [str(x) for x in (meta.get("source_memory_ids") or [])]
        evidence = meta.get("evidence") if isinstance(meta.get("evidence"), list) else []
        evidence_by_id = {
            str(item.get("memory_id")): item
            for item in evidence
            if isinstance(item, dict)
        }
        sources = []
        for memory_id in source_ids:
            mem = cur.execute(
                "SELECT id, content, status, created_at, updated_at, merged_into "
                "FROM memory_records WHERE id=?",
                (memory_id,),
            ).fetchone()
            ev = evidence_by_id.get(memory_id, {})
            current_hash = sha256_text(mem["content"]) if mem is not None else None
            expected_hash = ev.get("content_sha256")
            sources.append(
                {
                    "memory_id": memory_id,
                    "exists": mem is not None,
                    "content": mem["content"] if mem else None,
                    "current_content_sha256": current_hash,
                    "evidence_content_sha256": expected_hash,
                    "content_hash_matches": bool(
                        expected_hash is not None and expected_hash == current_hash
                    ),
                    "status": mem["status"] if mem else None,
                    "evidence_status": ev.get("status"),
                    "status_matches": bool(
                        mem is not None
                        and str(ev.get("status") or "") == str(mem["status"] or "")
                    ),
                    "updated_at": mem["updated_at"] if mem else None,
                    "evidence_updated_at": ev.get("updated_at"),
                    "updated_at_matches": bool(
                        mem is not None
                        and str(ev.get("updated_at") or "")
                        == str(mem["updated_at"] or "")
                    ),
                    "merged_into": mem["merged_into"] if mem else None,
                }
            )
        source_changed = not (
            len(sources) == len(evidence)
            and all(
                item["content_hash_matches"]
                and item["status_matches"]
                and item["updated_at_matches"]
                for item in sources
            )
        )
        proposals.append(
            {
                "proposal_id": rowd["id"],
                "status": rowd["status"],
                "reason": rowd["reason"],
                "source": rowd["source"],
                "created_at": rowd["created_at"],
                "detected_at": rowd["detected_at"],
                "resolved_at": rowd["resolved_at"],
                "resolved_by": rowd["resolved_by"],
                "chosen_memory_id": rowd["chosen_memory_id"],
                "corrected_content": rowd["corrected_content"],
                "memory_id_a": rowd["memory_id_a"],
                "memory_id_b": rowd["memory_id_b"],
                "rule": meta.get("rule"),
                "conflict_class": meta.get("conflict_class"),
                "confidence": meta.get("confidence"),
                "expires_at": meta.get("expires_at"),
                "task_id": meta.get("task_id"),
                "run_id": meta.get("run_id"),
                "algorithm_version": meta.get("algorithm_version"),
                "source_fingerprint": meta.get("source_fingerprint"),
                "source_memory_ids": source_ids,
                "before_state": before,
                "after_state": after,
                "sources": sources,
                "source_changed": source_changed,
                "expired": _is_expired(meta.get("expires_at")),
            }
        )

    pending = [item for item in proposals if item["status"] == "PENDING"]
    protected = next(
        (item for item in proposals if item["proposal_id"] == PROTECTED_ID), None
    )
    protected_ok = (
        protected is not None
        and protected["status"] == "PENDING"
        and not protected["source_changed"]
        and not protected["expired"]
    )

    payload = {
        "checked_at": __import__("datetime").datetime.now(
            __import__("datetime").timezone.utc
        ).isoformat(),
        "database": DB,
        "counts": counts,
        "total_corrections": len(proposals),
        "pending_count": len(pending),
        "expected_total": EXPECTED_TOTAL,
        "count_matches": len(pending) == EXPECTED_TOTAL,
        "protected_id": PROTECTED_ID,
        "protected_present": protected is not None,
        "protected_status": protected["status"] if protected else None,
        "protected_ok": protected_ok,
        "protected_sources_unchanged": (
            not protected["source_changed"] if protected else None
        ),
        "protected_rule": protected["rule"] if protected else None,
        "protected_conflict_class": (
            protected["conflict_class"] if protected else None
        ),
        "proposals": proposals,
    }

    os.makedirs(OUT_DIR, exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
    with open(MEM_BEFORE, "w", encoding="utf-8") as handle:
        json.dump(
            {
                "counts": counts["memory_records"],
                "rows": memory_snapshot,
                "corrections": [
                    {
                        "id": row["id"],
                        "status": row["status"],
                        "resolved_at": row["resolved_at"],
                        "resolved_by": row["resolved_by"],
                    }
                    for row in correction_rows
                ],
            },
            handle,
            ensure_ascii=False,
            indent=2,
        )

    print("pending", len(pending), "expected", EXPECTED_TOTAL, "match", len(pending) == EXPECTED_TOTAL)
    print("schema", schema_max, "counts", json.dumps(counts, ensure_ascii=False))
    print("protected", PROTECTED_ID, "present", protected is not None, "status", payload["protected_status"], "ok", protected_ok)
    changed = [item["proposal_id"] for item in pending if item["source_changed"]]
    print("source_changed", len(changed))
    expired = [item["proposal_id"] for item in pending if item["expired"]]
    print("expired", len(expired))
    con.close()


def _is_expired(value: Optional[str]) -> bool:
    if not value:
        return False
    from datetime import datetime, timezone

    raw = value.strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(raw)
    except ValueError:
        return False
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed <= datetime.now(timezone.utc)


if __name__ == "__main__":
    main()
