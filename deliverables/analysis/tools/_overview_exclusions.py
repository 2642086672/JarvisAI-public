"""Read-only: show WHICH memories the overview excludes and why (no values)."""
from __future__ import annotations

import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
sys.path.insert(0, os.path.join(ROOT, "jme"))

from app.config import load_settings  # noqa: E402
from app.database.connection import DatabaseManager  # noqa: E402
from app.services.memory_overview import (  # noqa: E402
    _is_expired,
    _metadata_safe,
    sensitivity_reasons,
)
from datetime import datetime, timezone  # noqa: E402

settings = load_settings()
manager = DatabaseManager(settings)
try:
    with manager.session() as session:
        from app.repositories.memory_repository import MemoryRepository

        records, total = MemoryRepository(session).list(
            status="ACTIVE", page=1, page_size=10_000
        )
finally:
    manager.dispose()

now = datetime.now(timezone.utc)
print("active total", total, "read", len(records))
for record in records:
    reasons = sensitivity_reasons(record.content or "", record.summary)
    if _is_expired(record.expires_at, now):
        reasons.append("expired")
    if not _metadata_safe(record.metadata_json):
        reasons.append("credential_metadata")
    if reasons:
        print(
            " EXCLUDED",
            record.id[:8],
            sorted(set(reasons)),
            "type=",
            record.memory_type,
            "len=",
            len(record.content or ""),
        )
        print("    preview:", (record.content or "")[:70])
