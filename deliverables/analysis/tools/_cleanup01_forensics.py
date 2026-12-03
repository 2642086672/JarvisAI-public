"""READ-ONLY forensic timeline for the protected proposal (cleanup-01)."""
from __future__ import annotations

import json
import os
import sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DB = os.path.join(ROOT, "jme", "data", "jme.db")
RESULTS = os.path.join(ROOT, "deliverables", "analysis", "cleanup01-results.json")
PROTECTED = "jmr-CONFLICT-7605dbde9359b9ed"

uri = "file:" + DB.replace("\\", "/") + "?mode=ro"
con = sqlite3.connect(uri, uri=True, timeout=15)
con.row_factory = sqlite3.Row
cur = con.cursor()

with open(RESULTS, encoding="utf-8") as handle:
    results = json.load(handle)
ids = [row["proposal_id"] for row in results["rows"]]
print("run rows", len(ids), "protected in run?", PROTECTED in ids)
print("run actor", results["actor"])
print("run stop_reason", results["stop_reason"])
print("run row times", results["rows"][0]["started_at"], "->", results["rows"][-1]["started_at"])

print("\n== full row for protected ==")
row = cur.execute("SELECT * FROM memory_corrections WHERE id=?", (PROTECTED,)).fetchone()
data = dict(row)
for key in ("before_state_json", "after_state_json"):
    data[key] = (data[key] or "")[:200]
print(json.dumps(data, ensure_ascii=False, indent=2))

print("\n== every audit row mentioning the protected id ==")
for audit in cur.execute(
    "SELECT id, action, actor, memory_id, created_at, detail_json "
    "FROM memory_audit_logs WHERE detail_json LIKE ? OR memory_id=? "
    "ORDER BY created_at",
    (f"%{PROTECTED}%", PROTECTED),
).fetchall():
    print(
        " ",
        audit["created_at"],
        audit["action"],
        "actor=",
        audit["actor"],
        "memory=",
        audit["memory_id"],
    )
    try:
        detail = json.loads(audit["detail_json"] or "{}")
    except ValueError:
        detail = {}
    extra = detail.get("extra") or {}
    print("     audit_id=", audit["id"])
    print("     reason=", detail.get("failure_reason") or detail.get("reason") or "")
    print("     extra=", json.dumps(extra, ensure_ascii=False)[:500])

print("\n== review snapshot stored in metadata ==")
meta = json.loads(row["metadata_json"] or "{}")
print(json.dumps(meta.get("review"), ensure_ascii=False, indent=2))
con.close()
