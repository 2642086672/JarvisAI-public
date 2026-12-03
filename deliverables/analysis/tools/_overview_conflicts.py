"""Read-only probe of relation() outcomes inside the overview categories."""
from __future__ import annotations

import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
sys.path.insert(0, os.path.join(ROOT, "jme"))

from app.config import load_settings  # noqa: E402
from app.core.auto_governance import Relation, relation  # noqa: E402
from app.database.connection import DatabaseManager  # noqa: E402
from app.services.memory_overview import (  # noqa: E402
    category_keys_for,
    sensitivity_reasons,
)

settings = load_settings()
manager = DatabaseManager(settings)
try:
    with manager.session() as session:
        from app.repositories.memory_repository import MemoryRepository

        records, _ = MemoryRepository(session).list(
            status="ACTIVE", page=1, page_size=10_000, sort_by="updated_at", sort_order="desc"
        )
        rows = [
            {"id": r.id, "type": r.memory_type, "content": r.content or "", "summary": r.summary}
            for r in records
        ]
finally:
    manager.dispose()

eligible = [
    r for r in rows if r["content"].strip() and not sensitivity_reasons(r["content"], r["summary"])
]
print("eligible", len(eligible))

for key in ("profile", "work", "interests", "projects"):
    subset = [r for r in eligible if key in category_keys_for(r["type"], r["content"])]
    counts = {"CONFLICT": 0, "DUPLICATE": 0, "UPDATE": 0, "INDEPENDENT": 0}
    samples = []
    for i, left in enumerate(subset):
        for right in subset[i + 1 :]:
            rel = relation(left["content"], right["content"])
            counts[rel] += 1
            if rel == Relation.CONFLICT and len(samples) < 4:
                samples.append((left["content"][:50], right["content"][:50]))
    print(f"\n{key}: n={len(subset)} {counts}")
    for a, b in samples:
        print("   A:", a)
        print("   B:", b)
