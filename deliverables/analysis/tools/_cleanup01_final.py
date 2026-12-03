"""READ-ONLY final verification for cleanup-01, including external-change audit."""
from __future__ import annotations

import hashlib
import json
import os
import sqlite3
from collections import Counter
from datetime import datetime, timezone
from typing import Any, Dict, List

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DB = os.path.join(ROOT, "jme", "data", "jme.db")
ANALYSIS = os.path.join(ROOT, "deliverables", "analysis")
OUT = os.path.join(ANALYSIS, "cleanup01-final.json")
PROTECTED = "jmr-CONFLICT-7605dbde9359b9ed"


def sha(text: str) -> str:
    return hashlib.sha256((text or "").encode("utf-8")).hexdigest()


def jl(name: str) -> Dict[str, Any]:
    with open(os.path.join(ANALYSIS, name), encoding="utf-8") as handle:
        return json.load(handle)


def main() -> None:
    pre = jl("cleanup01-precheck.json")
    plan = jl("cleanup01-plan.json")
    results = jl("cleanup01-results.json")
    before = jl("cleanup01-memory-before.json")

    uri = "file:" + DB.replace("\\", "/") + "?mode=ro"
    con = sqlite3.connect(uri, uri=True, timeout=15)
    con.row_factory = sqlite3.Row
    cur = con.cursor()

    before_rows = {row["id"]: row for row in before["rows"]}
    now_rows = {
        row["id"]: dict(row)
        for row in cur.execute(
            "SELECT id, memory_type, content, summary, status, created_at, updated_at, "
            "merged_into, forgotten_at, source_candidate_id, metadata_json "
            "FROM memory_records ORDER BY id"
        ).fetchall()
    }

    added = sorted(set(now_rows) - set(before_rows))
    removed = sorted(set(before_rows) - set(now_rows))
    changed_fields: List[Dict[str, Any]] = []
    for mid in sorted(set(before_rows) & set(now_rows)):
        old, new = before_rows[mid], now_rows[mid]
        diffs = [
            key
            for key in (
                "memory_type",
                "content",
                "summary",
                "status",
                "created_at",
                "updated_at",
                "merged_into",
                "forgotten_at",
                "source_candidate_id",
                "metadata_json",
            )
            if str(old.get(key)) != str(new.get(key))
        ]
        if diffs:
            changed_fields.append(
                {
                    "memory_id": mid,
                    "fields": diffs,
                    "content_changed": sha(old.get("content") or "")
                    != sha(new.get("content") or ""),
                }
            )

    target_ids = [
        item["proposal_id"]
        for item in pre["proposals"]
        if item["status"] == "PENDING"
    ]
    rows = cur.execute(
        "SELECT id, status, reason, resolved_at, resolved_by, metadata_json, "
        "memory_id_a, memory_id_b, before_state_json, after_state_json "
        "FROM memory_corrections"
    ).fetchall()
    corrections = {row["id"]: dict(row) for row in rows}

    run_rows = {row["proposal_id"]: row for row in results["rows"]}

    per_target = []
    for pid in target_ids:
        row = corrections.get(pid, {})
        meta = {}
        try:
            meta = json.loads(row.get("metadata_json") or "{}")
        except ValueError:
            meta = {}
        review = meta.get("review") or {}
        mine = run_rows.get(pid)
        per_target.append(
            {
                "proposal_id": pid,
                "final_status": row.get("status", "MISSING"),
                "resolved_at": row.get("resolved_at"),
                "resolved_by": row.get("resolved_by"),
                "review_source": review.get("source"),
                "review_actor_claim": review.get("client_actor_claim"),
                "handled_by_this_run": mine is not None,
                "run_http_status": (mine or {}).get("http_status"),
                "run_final_status": (mine or {}).get("final_status"),
                "is_protected": pid == PROTECTED,
            }
        )

    external = [
        item
        for item in per_target
        if item["final_status"] != "PENDING"
        and not item["handled_by_this_run"]
    ]

    audit_rows = cur.execute(
        "SELECT action, actor, created_at, detail_json FROM memory_audit_logs "
        "WHERE action IN ('CORRECTION_REJECT','P1:JMR_REVIEW:REJECTED',"
        "'P1:JMR_REVIEW:DENIED','P1:JMR_REVIEW:APPROVED') ORDER BY created_at"
    ).fetchall()
    run_window_start = results["rows"][0]["started_at"]
    run_window_end = results["rows"][-1]["started_at"]
    audit_by_window = Counter()
    for row in audit_rows:
        bucket = (
            "this_run"
            if run_window_start <= row["created_at"] <= "2026-11-18T08:20:30+00:00"
            else "other"
        )
        audit_by_window[(bucket, row["action"], row["actor"])] += 1

    protected_row = corrections.get(PROTECTED, {})
    protected_sources = []
    for mid in (protected_row.get("memory_id_a"), protected_row.get("memory_id_b")):
        if not mid:
            continue
        old, new = before_rows.get(mid), now_rows.get(mid)
        protected_sources.append(
            {
                "memory_id": mid,
                "exists": new is not None,
                "status": new["status"] if new else None,
                "content_unchanged": bool(
                    old and new and sha(old["content"]) == sha(new["content"])
                ),
            }
        )

    payload = {
        "verified_at": datetime.now(timezone.utc).isoformat(),
        "schema_max_version": cur.execute(
            "SELECT MAX(version) FROM schema_migrations"
        ).fetchone()[0],
        "counts": {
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
        },
        "memory": {
            "before_total": len(before_rows),
            "after_total": len(now_rows),
            "added": added,
            "removed": removed,
            "changed_count": len(changed_fields),
            "content_changed_count": sum(
                1 for item in changed_fields if item["content_changed"]
            ),
            "changed": changed_fields,
        },
        "proposals": {
            "target_total": len(target_ids),
            "status_counts": dict(Counter(item["final_status"] for item in per_target)),
            "handled_by_this_run": sum(
                1 for item in per_target if item["handled_by_this_run"]
            ),
            "external_changes": external,
            "per_target": per_target,
        },
        "protected": {
            "proposal_id": PROTECTED,
            "status": protected_row.get("status"),
            "resolved_at": protected_row.get("resolved_at"),
            "resolved_by": protected_row.get("resolved_by"),
            "status_at_precheck": pre["protected_status"],
            "sources": protected_sources,
        },
        "audit": {
            "by_window": [
                {"window": key[0], "action": key[1], "actor": key[2], "count": count}
                for key, count in sorted(audit_by_window.items())
            ],
            "run_window": [run_window_start, run_window_end],
        },
        "run": {
            "attempted": results["attempted"],
            "planned_close": results["planned_close"],
            "stop_reason": results["stop_reason"],
        },
    }

    with open(OUT, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)

    print("schema", payload["schema_max_version"])
    print("memory before/after", len(before_rows), len(now_rows))
    print("added", added, "removed", removed, "changed", len(changed_fields))
    print("proposal status", payload["proposals"]["status_counts"])
    print("handled by run", payload["proposals"]["handled_by_this_run"])
    print("external changes", json.dumps(external, ensure_ascii=False, indent=2))
    print("protected", payload["protected"]["status"], payload["protected"]["resolved_at"], payload["protected"]["resolved_by"])
    print("protected sources", protected_sources)
    print("audit by window:")
    for item in payload["audit"]["by_window"]:
        print("  ", item)
    con.close()


if __name__ == "__main__":
    main()
