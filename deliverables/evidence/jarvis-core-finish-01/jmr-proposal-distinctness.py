"""Verify pending JMR conflict proposals are distinct (read-only)."""
from __future__ import annotations

import sqlite3

DB = r"D:\JarvisAI\jme\data\jme.db"
con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)

total = con.execute("SELECT COUNT(*) FROM memory_corrections").fetchone()[0]
distinct_pairs = con.execute(
    "SELECT COUNT(*) FROM (SELECT DISTINCT memory_id_a, memory_id_b FROM memory_corrections)"
).fetchone()[0]
distinct_ids = con.execute(
    "SELECT COUNT(DISTINCT id) FROM memory_corrections"
).fetchone()[0]
pending = con.execute(
    "SELECT COUNT(*) FROM memory_corrections WHERE status='PENDING'"
).fetchone()[0]

print(f"total_rows={total}")
print(f"distinct_ids={distinct_ids}")
print(f"distinct_source_pairs={distinct_pairs}")
print(f"duplicate_pairs={distinct_pairs - distinct_ids if False else total - distinct_pairs}")
print(f"pending={pending}")

print("\nid_prefix_check (first 18 chars of distinct ids):")
rows = con.execute(
    "SELECT id FROM memory_corrections WHERE status='PENDING' ORDER BY id LIMIT 8"
).fetchall()
for (pid,) in rows:
    print(f"  {pid}  -> old_shortId='{pid[:12]}'  new_shortId='{pid.split('jmr-CONFLICT-')[-1][:10]}'")
con.close()
