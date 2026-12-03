"""Read-only schema and inventory snapshot for JME-MEMORY-OVERVIEW-01."""
from __future__ import annotations

import json
import os
import sqlite3

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DB = os.path.join(ROOT, "jme", "data", "jme.db")
OUT = os.path.join(ROOT, "deliverables", "analysis", "overview01-schema.json")

con = sqlite3.connect("file:" + DB.replace("\\", "/") + "?mode=ro", uri=True)
con.row_factory = sqlite3.Row
cur = con.cursor()

tables = [
    row[0]
    for row in cur.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' "
        "ORDER BY name"
    )
]
indexes = [
    row[0]
    for row in cur.execute(
        "SELECT name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%' "
        "ORDER BY name"
    )
]
payload = {
    "schema_max_version": cur.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0],
    "table_count": len(tables),
    "index_count": len(indexes),
    "tables": tables,
    "memory_records_columns": [
        row["name"] for row in cur.execute("PRAGMA table_info(memory_records)")
    ],
    "counts": {
        table: cur.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
        for table in tables
    },
}
con.close()

with open(OUT, "w", encoding="utf-8") as handle:
    json.dump(payload, handle, ensure_ascii=False, indent=2)

print("schema", payload["schema_max_version"])
print("tables", payload["table_count"], "indexes", payload["index_count"])
print("memory_records cols", len(payload["memory_records_columns"]))
print("counts", json.dumps(payload["counts"], ensure_ascii=False))
