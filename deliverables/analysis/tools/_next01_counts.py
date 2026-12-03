"""Read-only look at audit/governance counts for the new care center."""
from __future__ import annotations

import os
import sqlite3

DB = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))), "jme", "data", "jme.db")
uri = "file:" + DB.replace("\\", "/") + "?mode=ro"
con = sqlite3.connect(uri, uri=True)
cur = con.cursor()
print(
    "auto_memory_active",
    cur.execute(
        "SELECT COUNT(*) FROM memory_records WHERE status='ACTIVE' "
        "AND metadata_json LIKE '%auto-memory%'"
    ).fetchone()[0],
)
print("audit actions:")
for row in cur.execute(
    "SELECT action, COUNT(*) FROM memory_audit_logs GROUP BY action "
    "ORDER BY COUNT(*) DESC"
):
    print(" ", row)
print("recent audit:")
for row in cur.execute(
    "SELECT action, created_at, memory_id FROM memory_audit_logs "
    "ORDER BY created_at DESC LIMIT 12"
):
    print(" ", row)
print("terminal corrections:")
for row in cur.execute(
    "SELECT id, status, resolved_at, created_at FROM memory_corrections "
    "WHERE status!='PENDING'"
):
    print(" ", row)
con.close()


