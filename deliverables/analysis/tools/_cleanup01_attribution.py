"""READ-ONLY: attribute every review/reject audit row by time and actor."""
from __future__ import annotations

import json
import os
import sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DB = os.path.join(ROOT, "jme", "data", "jme.db")

uri = "file:" + DB.replace("\\", "/") + "?mode=ro"
con = sqlite3.connect(uri, uri=True, timeout=15)
con.row_factory = sqlite3.Row
cur = con.cursor()

print("== CORRECTION_REJECT by actor, with time range ==")
for row in cur.execute(
    "SELECT actor, COUNT(*), MIN(created_at), MAX(created_at) FROM memory_audit_logs "
    "WHERE action='CORRECTION_REJECT' GROUP BY actor ORDER BY MIN(created_at)"
):
    print(" ", row[0], row[1], row[2], "->", row[3])

print("\n== P1:JMR_REVIEW:* by action/actor, with time range ==")
for row in cur.execute(
    "SELECT action, actor, COUNT(*), MIN(created_at), MAX(created_at) "
    "FROM memory_audit_logs WHERE action LIKE 'P1:JMR_REVIEW:%' "
    "GROUP BY action, actor ORDER BY MIN(created_at)"
):
    print(" ", tuple(row))

print("\n== CORRECTION_REJECT rows NOT from this task (claim != cleanup) ==")
for row in cur.execute(
    "SELECT id, actor, memory_id, created_at, detail_json FROM memory_audit_logs "
    "WHERE action='CORRECTION_REJECT' AND actor != 'JarvisAI-HistoricalCleanup' "
    "ORDER BY created_at"
).fetchall():
    try:
        detail = json.loads(row["detail_json"] or "{}")
    except ValueError:
        detail = {}
    print(
        " ",
        row["created_at"],
        "actor=",
        row["actor"],
        "correction=",
        detail.get("correction_id"),
        "memory=",
        row["memory_id"],
    )

print("\n== JMR_REVIEW rows for those same corrections ==")
extras = [
    r["detail_json"]
    for r in cur.execute(
        "SELECT detail_json FROM memory_audit_logs WHERE action='CORRECTION_REJECT' "
        "AND actor != 'JarvisAI-HistoricalCleanup'"
    ).fetchall()
]
extra_ids = set()
for raw in extras:
    try:
        detail = json.loads(raw or "{}")
    except ValueError:
        continue
    if detail.get("correction_id"):
        extra_ids.add(detail["correction_id"])
for pid in sorted(extra_ids):
    row = cur.execute(
        "SELECT id, status, resolved_at, resolved_by FROM memory_corrections WHERE id=?",
        (pid,),
    ).fetchone()
    print(" ", pid, dict(row) if row else "MISSING")
con.close()
