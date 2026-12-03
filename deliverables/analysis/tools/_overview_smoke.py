"""Read-only smoke check of MemoryOverviewService against the live database.

Opens a real DatabaseManager (read path only) and prints the overview shape.
It never calls a write method. Run from ``jme/`` with the project venv.
"""
from __future__ import annotations

import json
import sys

from app.config import load_settings
from app.database.connection import DatabaseManager
from app.services.memory_overview import MemoryOverviewService


def main() -> int:
    settings = load_settings()
    manager = DatabaseManager(settings)
    try:
        overview = MemoryOverviewService(manager).build()
    finally:
        manager.dispose()

    print("eligible", overview["eligible_count"])
    print("excluded", overview["excluded_count"], overview["excluded_reasons"])
    print("source_version", overview["source_version"][:16])
    for category in overview["categories"]:
        print(
            f"  {category['key']:14s} items={category['item_count']:3d} "
            f"shown={len(category['items']):2d} uncertain={category['uncertain']}"
        )
        if category["items"]:
            sample = category["items"][0]
            print(f"      sample={sample['excerpt'][:60]}")
            print(f"      memory_id={sample['memory_id']}")

    # Independence check: every item id must exist as an ACTIVE memory.
    with manager.session() as session:
        from sqlalchemy import bindparam, text

        ids = {
            item["memory_id"]
            for category in overview["categories"]
            for item in category["items"]
        }
        statuses = {}
        if ids:
            stmt = text(
                "SELECT id, status FROM memory_records WHERE id IN :ids"
            ).bindparams(bindparam("ids", expanding=True))
            rows = session.execute(stmt, {"ids": sorted(ids)}).all()
            statuses = {row[0]: row[1] for row in rows}
    missing = [mid for mid in ids if mid not in statuses]
    not_active = [mid for mid in ids if statuses.get(mid) not in (None, "ACTIVE")]
    print("traceable ids", len(ids), "missing", missing, "not_active", not_active)
    return 0


if __name__ == "__main__":
    sys.exit(main())
