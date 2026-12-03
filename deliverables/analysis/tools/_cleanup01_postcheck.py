"""JMR-HISTORICAL-CLEANUP-01 Stage 4: post-run verification (READ-ONLY).

Opens SQLite mode=ro. Compares every memory_records row against the Stage-0
snapshot and counts proposal states, then writes:

    deliverables/analysis/cleanup01-postcheck.json
"""
from __future__ import annotations

import hashlib
import json
import os
import sqlite3
from typing import Any, Dict, List

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DB = os.path.join(ROOT, "jme", "data", "jme.db")
OUT_DIR = os.path.join(ROOT, "deliverables", "analysis")
BEFORE = os.path.join(OUT_DIR, "cleanup01-memory-before.json")
PRECHECK = os.path.join(OUT_DIR, "cleanup01-precheck.json")
PLAN = os.path.join(OUT_DIR, "cleanup01-plan.json")
RESULTS = os.path.join(OUT_DIR, "cleanup01-results.json")
OUT = os.path.join(OUT_DIR, "cleanup01-postcheck.json")

PROTECTED = "jmr-CONFLICT-7605dbde9359b9ed"


def sha256_text(value: str) -> str:
    return hashlib.sha256((value or "").encode("utf-8")).hexdigest()


def main() -> None:
    uri = "file:" + DB.replace("\\", "/") + "?mode=ro"
    con = sqlite3.connect(uri, uri=True, timeout=15)
    con.row_factory = sqlite3.Row
    cur = con.cursor()

    schema_max = cur.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0]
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
    }

    with open(BEFORE, encoding="utf-8") as handle:
        before = json.load(handle)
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
    changed: List[Dict[str, Any]] = []
    for memory_id in sorted(set(before_rows) & set(now_rows)):
        old = before_rows[memory_id]
        new = now_rows[memory_id]
        diffs = {}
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
        ):
            if str(old.get(key)) != str(new.get(key)):
                diffs[key] = {"before": old.get(key), "after": new.get(key)}
        content_changed = sha256_text(old.get("content") or "") != sha256_text(
            new.get("content") or ""
        )
        if diffs:
            changed.append(
                {
                    "memory_id": memory_id,
                    "fields": sorted(diffs),
                    "content_changed": content_changed,
                    "detail": diffs if content_changed else {},
                }
            )

    corrections = {
        row["id"]: dict(row)
        for row in cur.execute("SELECT * FROM memory_corrections").fetchall()
    }
    with open(PRECHECK, encoding="utf-8") as handle:
        precheck = json.load(handle)
    with open(PLAN, encoding="utf-8") as handle:
        plan = json.load(handle)
    with open(RESULTS, encoding="utf-8") as handle:
        results = json.load(handle)

    target_ids = [
        item["proposal_id"]
        for item in precheck["proposals"]
        if item["status"] == "PENDING"
    ]
    per_target = []
    for pid in target_ids:
        row = corrections.get(pid)
        per_target.append(
            {
                "proposal_id": pid,
                "baseline_status": next(
                    item["status"]
                    for item in precheck["proposals"]
                    if item["proposal_id"] == pid
                ),
                "final_status": row["status"] if row else "MISSING",
                "resolved_at": row["resolved_at"] if row else None,
                "resolved_by": row["resolved_by"] if row else None,
                "reason": row["reason"] if row else None,
            }
        )

    protected_row = corrections.get(PROTECTED)
    protected_sources = [
        row["memory_id"]
        for row in cur.execute(
            "SELECT memory_id_a AS memory_id FROM memory_corrections WHERE id=? "
            "UNION SELECT memory_id_b FROM memory_corrections WHERE id=?",
            (PROTECTED, PROTECTED),
        ).fetchall()
    ]
    protected_sources_state = []
    for memory_id in protected_sources:
        mem = now_rows.get(memory_id)
        old = before_rows.get(memory_id)
        protected_sources_state.append(
            {
                "memory_id": memory_id,
                "exists": mem is not None,
                "status": mem["status"] if mem else None,
                "content_unchanged_vs_before": bool(
                    mem is not None
                    and old is not None
                    and sha256_text(mem["content"] or "")
                    == sha256_text(old["content"] or "")
                ),
            }
        )

    # Audit rows written by this run: CORRECTION_REJECT + P1:JMR_REVIEW:REJECTED /
    # DENIED, restricted to the target proposal ids.
    audit = cur.execute(
        "SELECT action, COUNT(*) FROM memory_audit_logs "
        "WHERE action IN ('CORRECTION_REJECT', 'P1:JMR_REVIEW:REJECTED', "
        "'P1:JMR_REVIEW:DENIED', 'P1:JMR_REVIEW:APPROVED') GROUP BY action"
    ).fetchall()
    audit_counts = {row[0]: row[1] for row in audit}

    before_audit = {}
    # Baseline audit counts were captured by the precheck run's own file? Not
    # persisted, so recompute the "expected delta" from the plan instead.
    close_ids = {item["proposal_id"] for item in plan["items"] if item["set"] == "close"}
    stable_close_ids = {
        item["proposal_id"]
        for item in plan["items"]
        if item["set"] == "close" and not item["source_changed"]
    }
    changed_close_ids = close_ids - stable_close_ids
    reject_audit_ids = set()
    for row in cur.execute(
        "SELECT detail_json FROM memory_audit_logs WHERE action='CORRECTION_REJECT'"
    ):
        try:
            detail = json.loads(row["detail_json"] or "{}")
        except ValueError:
            detail = {}
        cid = detail.get("correction_id")
        if cid in close_ids:
            reject_audit_ids.add(cid)

    review_audit_ids = set()
    for row in cur.execute(
        "SELECT detail_json FROM memory_audit_logs "
        "WHERE action LIKE 'P1:JMR_REVIEW:%'"
    ):
        try:
            detail = json.loads(row["detail_json"] or "{}")
        except ValueError:
            detail = {}
        extra = detail.get("extra") or {}
        pid = extra.get("proposal_id") or detail.get("object_ref")
        if isinstance(pid, str) and pid in close_ids:
            review_audit_ids.add(pid)

    payload = {
        "checked_at": __import__("datetime").datetime.now(
            __import__("datetime").timezone.utc
        ).isoformat(),
        "counts": counts,
        "memory": {
            "before_total": len(before_rows),
            "after_total": len(now_rows),
            "added": added,
            "removed": removed,
            "changed_count": len(changed),
            "content_changed_count": sum(1 for item in changed if item["content_changed"]),
            "changed": changed,
        },
        "proposals": {
            "target_total": len(target_ids),
            "pending_kept": [item["proposal_id"] for item in per_target if item["final_status"] == "PENDING"],
            "rejected": [item["proposal_id"] for item in per_target if item["final_status"] == "REJECTED"],
            "void": [item["proposal_id"] for item in per_target if item["final_status"] == "VOID"],
            "missing": [item["proposal_id"] for item in per_target if item["final_status"] == "MISSING"],
            "per_target": per_target,
        },
        "protected": {
            "proposal_id": PROTECTED,
            "status": protected_row["status"] if protected_row else "MISSING",
            "resolved_at": protected_row["resolved_at"] if protected_row else None,
            "resolved_by": protected_row["resolved_by"] if protected_row else None,
            "sources": protected_sources_state,
        },
        "audit": {
            "service_counts": audit_counts,
            "close_candidates": len(close_ids),
            "correction_reject_audits_for_scope": len(reject_audit_ids),
            "jmr_review_audits_for_scope": len(review_audit_ids),
            # The 9 merged-source proposals are VOIDed by the source revalidation
            # path, which never reaches reject_correction. They are therefore
            # expected to have a JMR review audit but no CORRECTION_REJECT row.
            "expected_correction_reject": len(stable_close_ids),
            "correction_reject_missing": sorted(stable_close_ids - reject_audit_ids),
            "correction_reject_absent_by_design": sorted(
                changed_close_ids - reject_audit_ids
            ),
            "jmr_review_missing": sorted(close_ids - review_audit_ids),
        },
        "run": {
            "attempted": results["attempted"],
            "planned_close": results["planned_close"],
            "stop_reason": results["stop_reason"],
        },
    }

    with open(OUT, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)

    print("schema", schema_max)
    print("memory before/after", len(before_rows), len(now_rows))
    print("added", added, "removed", removed)
    print("changed", len(changed), "content_changed", payload["memory"]["content_changed_count"])
    print("proposals pending", len(payload["proposals"]["pending_kept"]), "rejected", len(payload["proposals"]["rejected"]), "void", len(payload["proposals"]["void"]), "missing", len(payload["proposals"]["missing"]))
    print("protected", payload["protected"]["status"], payload["protected"]["sources"])
    print("audit", json.dumps(payload["audit"], ensure_ascii=False))
    con.close()


if __name__ == "__main__":
    main()
