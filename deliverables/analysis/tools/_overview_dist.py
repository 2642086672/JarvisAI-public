"""Read-only look at memory_records distribution for overview tuning."""
from __future__ import annotations

import os
import sqlite3
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DB = os.path.join(ROOT, "jme", "data", "jme.db")
con = sqlite3.connect("file:" + DB.replace("\\", "/") + "?mode=ro", uri=True)

print("importance distribution:")
for row in con.execute(
    "SELECT importance, COUNT(*) FROM memory_records WHERE status='ACTIVE' "
    "GROUP BY importance ORDER BY importance"
):
    print(" ", row)

print("\nupdated_at by day:")
for row in con.execute(
    "SELECT substr(updated_at, 1, 10), COUNT(*) FROM memory_records "
    "WHERE status='ACTIVE' GROUP BY substr(updated_at,1,10) ORDER BY 1"
):
    print(" ", row)

print("\ncreated_at by day:")
for row in con.execute(
    "SELECT substr(created_at, 1, 10), COUNT(*) FROM memory_records "
    "WHERE status='ACTIVE' GROUP BY substr(created_at,1,10) ORDER BY 1"
):
    print(" ", row)
con.close()
