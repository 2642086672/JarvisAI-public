"""READ-ONLY: separate the 62 task targets from the 7 pre-existing rows."""
from __future__ import annotations

import json
import os
import sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DB = os.path.join(ROOT, "jme", "data", "jme.db")
PRECHECK = os.path.join(ROOT, "deliverables", "analysis", "cleanup01-precheck.json")

uri = "file:" + DB.replace("\\", "/") + "?mode=ro"
con = sqlite3.connect(uri, uri=True, timeout=15)
con.row_factory = sqlite3.Row
cur = con.cursor()

with open(PRECHECK, encoding="utf-8") as handle:
    precheck = json.load(handle)
target = {
    item["proposal_id"]
    for item in precheck["proposals"]
    if item["status"] == "PENDING"
}
print("task targets", len(target))

from collections import Counter

target_counts = Counter()
other_counts = Counter()
for row in cur.execute(
    "SELECT id, status FROM memory_corrections"
).fetchall():
    if row["id"] in target:
        target_counts[row["status"]] += 1
    else:
        other_counts[row["status"]] += 1

print("target total", sum(target_counts.values()), dict(target_counts))
print("other total ", sum(other_counts.values()), dict(other_counts))
print("grand total ", sum(target_counts.values()) + sum(other_counts.values()))

print("\nother (non-target) rows:")
for row in cur.execute(
    "SELECT id, status, resolved_by FROM memory_corrections"
).fetchall():
    if row["id"] not in target:
        print(" ", row["id"], row["status"], row["resolved_by"])
con.close()
