"""READ-ONLY: exact final memory_corrections distribution (cleanup-01)."""
from __future__ import annotations

import os
import sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DB = os.path.join(ROOT, "jme", "data", "jme.db")
uri = "file:" + DB.replace("\\", "/") + "?mode=ro"
con = sqlite3.connect(uri, uri=True, timeout=15)
con.row_factory = sqlite3.Row
cur = con.cursor()

rows = cur.execute(
    "SELECT status, COUNT(*) AS n FROM memory_corrections GROUP BY status ORDER BY status"
).fetchall()
total = 0
for row in rows:
    print(f"{row['status']:10s} {row['n']}")
    total += row["n"]
print("TOTAL     ", total)

print("\nnon-target rows (created before 2026-11-17T08:25:18):")
for row in cur.execute(
    "SELECT id, status, resolved_at, resolved_by FROM memory_corrections "
    "WHERE created_at < '2026-11-17T08:25:18.9' OR created_at > '2026-11-17T08:25:19' "
    "ORDER BY created_at"
).fetchall():
    print(" ", row["id"], row["status"], row["resolved_at"], row["resolved_by"])

print("\ntarget rows status:")
for row in cur.execute(
    "SELECT status, COUNT(*) n FROM memory_corrections "
    "WHERE created_at BETWEEN '2026-11-17T08:25:18.9' AND '2026-11-17T08:25:19' "
    "GROUP BY status"
).fetchall():
    print(" ", row["status"], row["n"])
con.close()
