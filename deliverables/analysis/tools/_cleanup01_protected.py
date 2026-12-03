"""READ-ONLY: prove the protected proposal was never reviewed (cleanup-01)."""
from __future__ import annotations

import json
import os
import sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DB = os.path.join(ROOT, "jme", "data", "jme.db")
PROTECTED = "jmr-CONFLICT-7605dbde9359b9ed"

uri = "file:" + DB.replace("\\", "/") + "?mode=ro"
con = sqlite3.connect(uri, uri=True, timeout=15)
con.row_factory = sqlite3.Row
cur = con.cursor()

print("protected row:")
row = cur.execute(
    "SELECT id, status, reason, resolved_at, resolved_by, chosen_memory_id, "
    "corrected_content FROM memory_corrections WHERE id=?",
    (PROTECTED,),
).fetchone()
print(" ", dict(row) if row else "MISSING")

print("protected review audits:")
found = 0
for audit in cur.execute(
    "SELECT id, action, actor, created_at, detail_json FROM memory_audit_logs "
    "WHERE action LIKE 'P1:JMR_REVIEW:%'"
).fetchall():
    try:
        detail = json.loads(audit["detail_json"] or "{}")
    except ValueError:
        detail = {}
    extra = detail.get("extra") or {}
    if extra.get("proposal_id") == PROTECTED:
        found += 1
        print("  FOUND", dict(audit))
print("  count", found)

print("protected CORRECTION_* audits:")
again = 0
for audit in cur.execute(
    "SELECT id, action, created_at, detail_json FROM memory_audit_logs "
    "WHERE action IN ('CORRECTION_REJECT','CORRECTION_RESOLVE')"
).fetchall():
    try:
        detail = json.loads(audit["detail_json"] or "{}")
    except ValueError:
        detail = {}
    if detail.get("correction_id") == PROTECTED:
        again += 1
        print("  FOUND", dict(audit))
print("  count", again)
con.close()
