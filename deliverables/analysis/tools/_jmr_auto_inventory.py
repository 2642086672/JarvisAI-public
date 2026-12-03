"""Read-only inventory for the JMR auto-execution switch design."""
from __future__ import annotations

import json
import os
import sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DB = os.path.join(ROOT, "jme", "data", "jme.db")

con = sqlite3.connect("file:" + DB.replace("\\", "/") + "?mode=ro", uri=True)

print("=== proposal status ===")
for status, count in con.execute(
    "SELECT status, COUNT(*) FROM memory_corrections GROUP BY status ORDER BY status"
):
    print(f"  {status}: {count}")

print("\n=== pending by rule ===")
try:
    for rule, count in con.execute(
        "SELECT rule, COUNT(*) FROM memory_corrections WHERE status='PENDING' GROUP BY rule"
    ):
        print(f"  {rule}: {count}")
except sqlite3.OperationalError as exc:
    print("  (no rule column)", exc)

print("\n=== jmr settings ===")
rows = list(
    con.execute("SELECT key, value FROM system_settings WHERE key LIKE 'jmr%'")
)
if not rows:
    print("  none")
for key, value in rows:
    print(f"  {key} = {value}")

print("\n=== pending TTL sample ===")
try:
    for row in con.execute(
        "SELECT id, rule, status, created_at FROM memory_corrections "
        "WHERE status='PENDING' ORDER BY created_at DESC LIMIT 5"
    ):
        print(f"  {row[1]:<14} {row[0][:28]} created={row[3]}")
except sqlite3.OperationalError as exc:
    print("  ", exc)

con.close()
