"""Read-only analysis of the 62 PENDING JMR proposals (JME-AUTO-GOVERNANCE-01 §5).

This script performs SELECTs only. It never updates a proposal, candidate or
memory. Per the task it produces an analysis and a governance plan, NOT actions.
"""
from __future__ import annotations

import json
import sqlite3
from collections import Counter

from app.core.auto_governance import Relation, relation

DB = r"D:\JarvisAI\jme\data\jme.db"
NOW = "2026-11-18T00:00:00+00:00"


def main() -> None:
    con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row

    rows = con.execute(
        "SELECT id, memory_id_a, memory_id_b, created_at, metadata_json "
        "FROM memory_corrections WHERE status='PENDING'"
    ).fetchall()

    ids = {r["memory_id_a"] for r in rows} | {r["memory_id_b"] for r in rows}
    contents: dict[str, str] = {}
    statuses: dict[str, str] = {}
    if ids:
        placeholders = ",".join("?" for _ in ids)
        for m in con.execute(
            f"SELECT id, status, content FROM memory_records "
            f"WHERE id IN ({placeholders})",
            tuple(ids),
        ):
            contents[m["id"]] = m["content"] or ""
            statuses[m["id"]] = m["status"]

    rel_counter: Counter = Counter()
    classes: Counter = Counter()
    expired = 0
    sources = Counter()
    duplicate_ids: list[str] = []
    update_ids: list[str] = []
    conflict_ids: list[str] = []
    independent_ids: list[str] = []

    for row in rows:
        meta = json.loads(row["metadata_json"] or "{}")
        classes[(meta.get("rule"), meta.get("conflict_class"))] += 1
        if meta.get("expires_at") and meta["expires_at"] <= NOW:
            expired += 1
        sources[row["memory_id_a"]] += 1
        a, b = row["memory_id_a"], row["memory_id_b"]
        if a not in contents or b not in contents:
            rel_counter["MISSING_SOURCE"] += 1
            continue
        if statuses.get(a) != "ACTIVE" or statuses.get(b) != "ACTIVE":
            rel_counter["NON_ACTIVE_SOURCE"] += 1
            continue
        rel = relation(contents[a], contents[b])
        rel_counter[rel] += 1
        if rel == Relation.DUPLICATE:
            duplicate_ids.append(row["id"])
        elif rel == Relation.UPDATE:
            update_ids.append(row["id"])
        elif rel == Relation.CONFLICT:
            conflict_ids.append(row["id"])
        else:
            independent_ids.append(row["id"])

    print("pending_proposals:", len(rows))
    print("created_at_range:",
          min((r["created_at"] for r in rows), default=None), "->",
          max((r["created_at"] for r in rows), default=None))
    print("rule_class_breakdown:", dict(classes))
    print("expired_by_own_expires_at:", expired)
    print("relation_breakdown:", dict(rel_counter))
    print("distinct_source_memories:", len(ids))
    print("most_reused_source:", sources.most_common(3))
    print()
    print("safe_auto_classifiable (duplicate/update):", len(duplicate_ids) + len(update_ids))
    print("needs_human (conflict):", len(conflict_ids))
    print("no_longer_comparable (independent):", len(independent_ids))
    print()
    print("duplicate_proposal_ids:", duplicate_ids)
    print("update_proposal_ids:", update_ids)
    print()
    print("plan: no proposal state is changed by this analysis.")
    con.close()


if __name__ == "__main__":
    main()
