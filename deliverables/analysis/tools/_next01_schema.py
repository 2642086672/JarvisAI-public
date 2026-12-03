"""JARVIS-NEXT-01 read-only schema inspection (no writes)."""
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
    print("schema_migrations:")
    for row in cur.execute("SELECT * FROM schema_migrations").fetchall():
        print(" ", dict(row))
    for table in ("memory_corrections", "memory_summaries", "memory_merges", "memory_lifecycle_reviews"):
        print(f"\n== {table} columns ==")
        print([r[1] for r in cur.execute(f"PRAGMA table_info({table})").fetchall()])
        print("status counts:")
        for row in cur.execute(
            f"SELECT status, COUNT(*) FROM {table} GROUP BY status ORDER BY status"
        ).fetchall():
            print("  ", tuple(row))
    con.close()


if __name__ == "__main__":
    main()


