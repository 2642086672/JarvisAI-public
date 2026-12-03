"""READ-ONLY: reconcile pre vs post memory_corrections row sets exactly."""
from __future__ import annotations

import json
import os
import sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DB = os.path.join(ROOT, "jme", "data", "jme.db")
BEFORE = os.path.join(ROOT, "deliverables", "analysis", "cleanup01-memory-before.json")
PRECHECK = os.path.join(ROOT, "deliverables", "analysis", "cleanup01-precheck.json")

uri = "file:" + DB.replace("\\", "/") + "?mode=ro"
con = sqlite3.connect(uri, uri=True, timeout=15)
con.row_factory = sqlite3.Row
cur = con.cursor()

with open(BEFORE, encoding="utf-8") as handle:
    before = json.load(handle)
before_ids = {row["id"]: row["status"] for row in before["corrections"]}
with open(PRECHECK, encoding="utf-8") as handle:
    precheck = json.load(handle)
pre_ids = {item["proposal_id"]: item["status"] for item in precheck["proposals"]}

now_ids = {
    row["id"]: row["status"]
    for row in cur.execute("SELECT id, status FROM memory_corrections").fetchall()
}

print("before.corrections", len(before_ids))
print("precheck.proposals", len(pre_ids))
print("now", len(now_ids))
print("before - now (DISAPPEARED):", sorted(set(before_ids) - set(now_ids)))
print("now - before (NEW):", sorted(set(now_ids) - set(before_ids)))
print("precheck - before:", sorted(set(pre_ids) - set(before_ids)))
print("before - precheck:", sorted(set(before_ids) - set(pre_ids)))

missing = sorted(set(before_ids) - set(now_ids))
for mid in missing:
    print("\nMISSING ROW DETAIL", mid, "status_before=", before_ids[mid])
    for audit in cur.execute(
        "SELECT id, action, actor, created_at, detail_json FROM memory_audit_logs "
        "WHERE detail_json LIKE ? ORDER BY created_at",
        (f"%{mid}%",),
    ).fetchall():
        try:
            detail = json.loads(audit["detail_json"] or "{}")
        except ValueError:
            detail = {}
        print(
            "  audit",
            audit["created_at"],
            audit["action"],
            "actor=",
            audit["actor"],
            "cid=",
            detail.get("correction_id"),
        )
con.close()
