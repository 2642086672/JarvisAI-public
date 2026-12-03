"""Read-only: prove the overview endpoint writes nothing (before/after)."""
from __future__ import annotations

import json
import os
import sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DB = os.path.join(ROOT, "jme", "data", "jme.db")
OUT = os.path.join(ROOT, "deliverables", "analysis", "overview01-readonly.json")

WATCH = (
    "memory_records",
    "memory_candidates",
    "memory_corrections",
    "memory_summaries",
    "memory_merges",
    "memory_audit_logs",
    "memory_sources",
    "memory_forget_requests",
)


def snapshot() -> dict:
    con = sqlite3.connect("file:" + DB.replace("\\", "/") + "?mode=ro", uri=True)
    try:
        payload = {}
        for table in WATCH:
            rows = con.execute(f"SELECT * FROM {table} ORDER BY 1").fetchall()
            payload[table] = [list(row) for row in rows]
        payload["schema"] = con.execute(
            "SELECT MAX(version) FROM schema_migrations"
        ).fetchone()[0]
        return payload
    finally:
        con.close()


def main() -> int:
    current = snapshot()
    path = OUT
    if not os.path.exists(path):
        with open(path, "w", encoding="utf-8") as handle:
            json.dump({"baseline": current}, handle, ensure_ascii=False)
        print("baseline written")
        return 0

    with open(path, encoding="utf-8") as handle:
        stored = json.load(handle)["baseline"]

    diffs = [
        table
        for table in WATCH
        if stored.get(table) != current.get(table)
    ]
    print("tables compared", len(WATCH))
    print("changed", diffs)
    print("schema", current["schema"])
    for table in WATCH:
        print(f"  {table:28s} {len(current[table])} rows")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
