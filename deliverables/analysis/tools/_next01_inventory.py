"""JARVIS-NEXT-01 read-only inventory of the live JME database.

This script opens the SQLite file in immutable/read-only mode and only issues
SELECT statements. It never writes, migrates or vacuums.
"""
from __future__ import annotations

import json
import os
import sqlite3
import sys

DB = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))), "jme", "data", "jme.db")


def connect() -> sqlite3.Connection:
    uri = "file:" + DB.replace("\\", "/") + "?mode=ro"
    con = sqlite3.connect(uri, uri=True)
    con.row_factory = sqlite3.Row
    return con


def main() -> None:
    con = connect()
    cur = con.cursor()
    print("DB:", DB)
    print("schema_version:", cur.execute("PRAGMA user_version").fetchone()[0])
    tables = [
        row[0]
        for row in cur.execute(
            "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
        ).fetchall()
    ]
    print("tables:", json.dumps(tables, ensure_ascii=False))

    for table in ("memory_records", "memory_candidates"):
        if table not in tables:
            continue
        print(f"\n== {table} ==")
        for row in cur.execute(
            f"SELECT status, COUNT(*) FROM {table} GROUP BY status ORDER BY status"
        ).fetchall():
            print(" ", row[0], row[1])

    if "memory_candidates" in tables:
        print("\n== candidates by status ==")
        for row in cur.execute(
            "SELECT status, COUNT(*) FROM memory_candidates "
            "GROUP BY status ORDER BY status"
        ).fetchall():
            print(" ", tuple(row))

    print("\n== memory_summaries / memory_corrections / memory_merges ==")
    for table in ("memory_summaries", "memory_corrections", "memory_merges"):
        if table not in tables:
            print(" ", table, "MISSING")
            continue
        for row in cur.execute(
            f"SELECT status, COUNT(*) FROM {table} GROUP BY status ORDER BY status"
        ).fetchall():
            print(" ", table, row[0], row[1])

    print("\n== p1 tables ==")
    for row in cur.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'p1_%' ORDER BY name"
    ).fetchall():
        print(" ", row[0])

    con.close()


if __name__ == "__main__":
    sys.exit(main())


