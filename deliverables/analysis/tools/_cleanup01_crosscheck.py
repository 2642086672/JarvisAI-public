"""READ-ONLY cross-check of the live portal counts against the DB (cleanup-01)."""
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

print("== memory_corrections ==")
for row in cur.execute(
    "SELECT status, COUNT(*) FROM memory_corrections GROUP BY status ORDER BY status"
):
    print(" ", row[0], row[1])
print("pending ids:", [r[0] for r in cur.execute(
    "SELECT id FROM memory_corrections WHERE status='PENDING'"
).fetchall()])
print("== memory_summaries ==")
for row in cur.execute(
    "SELECT status, COUNT(*) FROM memory_summaries GROUP BY status"
):
    print(" ", row[0], row[1])
print("== memory_merges ==")
for row in cur.execute(
    "SELECT status, COUNT(*) FROM memory_merges GROUP BY status"
):
    print(" ", row[0], row[1])
print("== jmr review snapshots (metadata.review.source) ==")
from collections import Counter

sources = Counter()
for table in ("memory_corrections", "memory_summaries", "memory_merges"):
    for row in cur.execute(f"SELECT metadata_json FROM {table}").fetchall():
        try:
            meta = json.loads(row[0] or "{}")
        except ValueError:
            continue
        review = meta.get("review") or {}
        sources[(table, str(review.get("source")))] += 1
for key, count in sorted(sources.items()):
    print(" ", key, count)
con.close()
