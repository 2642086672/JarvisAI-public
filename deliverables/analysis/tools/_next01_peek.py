"""Read-only peek at the 62 PENDING memory_corrections (JMR historical set)."""
from __future__ import annotations

import json
import os
import sqlite3

DB = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))), "jme", "data", "jme.db")


def main() -> None:
    uri = "file:" + DB.replace("\\", "/") + "?mode=ro"
    con = sqlite3.connect(uri, uri=True)
    con.row_factory = sqlite3.Row
    cur = con.cursor()
    rows = cur.execute(
        "SELECT * FROM memory_corrections WHERE status='PENDING' "
        "ORDER BY created_at, id"
    ).fetchall()
    print("pending:", len(rows))
    for row in rows[:3]:
        record = dict(row)
        print(json.dumps(record, ensure_ascii=False, indent=2)[:4000])
        print("-" * 60)
    print("distinct sources:", cur.execute(
        "SELECT source, COUNT(*) FROM memory_corrections WHERE status='PENDING' GROUP BY source"
    ).fetchall())
    con.close()


if __name__ == "__main__":
    main()


