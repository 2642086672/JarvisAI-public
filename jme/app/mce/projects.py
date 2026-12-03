"""Read-only project index for MCE-01B (``GET /api/v1/mce/projects``).

A project has no row of its own: JME schema v6 is frozen and a memory's project
binding is only ever an *explicit* declaration inside ``metadata_json`` (or, for
the graph, a ``PROJECT`` node). This module derives the index from exactly those
two sources and writes nothing:

* every ``ACTIVE`` memory whose metadata/tag/marker names a project
  (``metadata_project_id`` — the same function ``/mce/resolve`` uses, so a
  project that can be resolved also appears here);
* every ``ACTIVE`` JKG ``PROJECT`` node with a live source memory.

Exclusions mirror the resolver:

* ``DELETED`` / ``ARCHIVED`` / ``MERGED`` rows are never seen (the scan asks for
  ``ACTIVE`` only);
* an expired or forgotten row is skipped even if its status is still stale;
* an ``INVALID`` node is never listed (status filter) and a node whose source
  memory is gone is skipped, because a forgotten fact must not keep a project
  alive.

Only identifiers, labels and counts leave this module: no memory body, no
metadata value, no audit row. JKG is optional and degrades to "memories only";
a graph read failure must never take the list down.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Dict, List, Mapping, Optional, Sequence, Tuple

from ..core.timeutils import parse_iso, utc_now_iso
from .models import (
    content_preview,
    metadata_project_id,
    metadata_project_name,
    normalize_project_id,
    parse_metadata,
)

#: Upper bound of memory rows one list request may scan. Low enough to keep a
#: single call cheap on a large personal database, high enough that the counts
#: are complete in practice. The contract has no "truncated" field, so the value
#: is documented here instead of silently changing the shape of the response.
MAX_PROJECT_MEMORY_SCAN = 50_000
MAX_PROJECT_JKG_SCAN = 2_000
_SCAN_PAGE = 500
#: Fallback only: the real page size comes from the JKG config so a deployment
#: with a smaller ``jkg.max_page_size`` is never refused by a hard-coded value.
_JKG_NODE_PAGE = 50


@dataclass(frozen=True)
class ProjectSummary:
    """One project row of the index. Counts/ids only, never content."""

    project_id: str
    display_name: str
    memory_count: int = 0
    last_active_at: Optional[str] = None


def _is_expired(expires_at: Any, now: datetime) -> bool:
    if expires_at is None or str(expires_at).strip() == "":
        return False
    try:
        value = parse_iso(str(expires_at))
    except (TypeError, ValueError):
        # Cannot prove it is current; fail closed, exactly as the resolver does.
        return True
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value <= now


def _new_aggregate() -> Dict[str, Any]:
    return {"memory_count": 0, "last_active_at": None, "name": None, "name_at": None}


def _scan_memory_projects(
    projection, *, now: datetime
) -> Dict[str, Dict[str, Any]]:
    """Aggregate project declarations page by page; keep only counters."""
    aggregates: Dict[str, Dict[str, Any]] = {}
    after_created_at = ""
    after_id = ""
    scanned = 0
    bound = utc_now_iso()
    while scanned < MAX_PROJECT_MEMORY_SCAN:
        page_size = min(_SCAN_PAGE, MAX_PROJECT_MEMORY_SCAN - scanned)
        page = projection.scan_memories(
            statuses=("ACTIVE",),
            limit=page_size,
            after_created_at=after_created_at,
            after_id=after_id,
            created_at_lte=bound,
            newest_first=True,
        )
        if not page:
            break
        for row in page:
            scanned += 1
            if row.get("forgotten_at"):
                continue
            if _is_expired(row.get("expires_at"), now):
                continue
            content = str(row.get("content") or "")
            if not content.strip():
                continue
            metadata = parse_metadata(row.get("metadata_json"))
            if metadata is None:
                continue
            project_id = metadata_project_id(metadata, content)
            if project_id is None:
                continue
            entry = aggregates.setdefault(project_id, _new_aggregate())
            entry["memory_count"] += 1
            stamp = str(row.get("updated_at") or row.get("created_at") or "")
            if stamp and (entry["last_active_at"] is None or stamp > entry["last_active_at"]):
                entry["last_active_at"] = stamp
            name = metadata_project_name(metadata)
            if name and (entry["name_at"] is None or stamp > entry["name_at"]):
                entry["name"] = name
                entry["name_at"] = stamp
        last = page[-1]
        after_created_at = str(last.get("created_at", "") or "")
        after_id = str(last.get("id", "") or "")
        if len(page) < page_size:
            break
    return aggregates


def _project_nodes(jkg_adapter) -> List[Mapping[str, Any]]:
    """ACTIVE PROJECT nodes with a live source, bounded. Never raises."""
    if jkg_adapter is None:
        return []
    try:
        state = jkg_adapter.state()
        state_value = getattr(state, "value", str(state))
        if state_value != "ready":
            return []
        config = jkg_adapter.config()
        page_limit = max(
            1,
            min(
                int(getattr(config, "page_size", _JKG_NODE_PAGE)),
                int(getattr(config, "max_page_size", _JKG_NODE_PAGE)),
            ),
        )
        query_service = jkg_adapter.query_service()
    except Exception:  # noqa: BLE001 - optional enrichment, never fails the list
        return []

    nodes: List[Mapping[str, Any]] = []
    offset = 0
    while len(nodes) < MAX_PROJECT_JKG_SCAN:
        page_size = min(page_limit, MAX_PROJECT_JKG_SCAN - len(nodes))
        try:
            page = query_service.list_nodes(
                entity_type="PROJECT",
                status="ACTIVE",
                limit=page_size,
                offset=offset,
            )
        except Exception:  # noqa: BLE001
            break
        items = list(page.get("items") or ())
        nodes.extend(items)
        if len(items) < page_size:
            break
        offset += len(items)
    return nodes


def _node_project_id(node: Mapping[str, Any]) -> Optional[str]:
    metadata = node.get("metadata")
    project_id = normalize_project_id(
        metadata_project_id(metadata) if isinstance(metadata, Mapping) else None
    )
    if project_id is not None:
        return project_id
    # A PROJECT node's label is the only identifier it has beyond metadata.
    # The persisted id of the memory that produced it is not readable here, and
    # the label is what /resolve shows to a human, so it is the last resort.
    return normalize_project_id(node.get("name"))


def list_projects(
    projection,
    *,
    jkg_adapter=None,
    governance=None,
) -> List[ProjectSummary]:
    """Build the full (unpaginated) project index, deterministically ordered."""
    now = datetime.now(timezone.utc)
    aggregates = _scan_memory_projects(projection, now=now)

    for node in _project_nodes(jkg_adapter):
        if node.get("source_memory_valid") is False:
            # A project kept alive only by a forgotten/missing memory would
            # resurrect content the lifecycle already retired.
            continue
        project_id = _node_project_id(node)
        if project_id is None:
            continue
        entry = aggregates.setdefault(project_id, _new_aggregate())
        if not entry["name"]:
            node_metadata = node.get("metadata")
            label = (
                metadata_project_name(node_metadata)
                if isinstance(node_metadata, Mapping)
                else None
            )
            if not label:
                label = content_preview(str(node.get("name") or ""), 120)[0]
            if label:
                entry["name"] = label
        # A node's updated_at moves whenever the graph re-derives it; it is a
        # sensible activity stamp only for a project that has no memory of its
        # own yet. For memory-backed projects the memory stamp is the truth.
        if entry["memory_count"] == 0:
            stamp = str(node.get("updated_at") or node.get("created_at") or "")
            if stamp and (
                entry["last_active_at"] is None or stamp > entry["last_active_at"]
            ):
                entry["last_active_at"] = stamp

    summaries: List[ProjectSummary] = []
    for project_id, entry in aggregates.items():
        display_name = entry["name"] or project_id
        if governance is not None:
            try:
                # Labels are rendered into a prompt line elsewhere; a label that
                # carries a credential or injected instruction must not be
                # echoed here either. Falling back to the id keeps the project
                # visible without repeating the unsafe text.
                if not governance.inspect_text(display_name).allowed:
                    display_name = project_id
                if not governance.inspect_text(project_id).allowed:
                    continue
            except Exception:  # noqa: BLE001 - governance is a filter, not a fault
                display_name = project_id
        summaries.append(
            ProjectSummary(
                project_id=project_id,
                display_name=content_preview(display_name, 120)[0] or project_id,
                memory_count=int(entry["memory_count"]),
                last_active_at=entry["last_active_at"],
            )
        )

    # Newest activity first, then id: stable and independent of scan order.
    summaries.sort(key=lambda item: item.project_id)
    summaries.sort(key=lambda item: item.last_active_at or "", reverse=True)
    return summaries


def paginate_projects(
    projects: Sequence[ProjectSummary], *, page: int, page_size: int
) -> Tuple[List[ProjectSummary], int]:
    """One page plus the total, using the same 1-based convention as JME lists."""
    total = len(projects)
    start = (max(1, int(page)) - 1) * max(1, int(page_size))
    return list(projects[start : start + page_size]), total


__all__ = [
    "MAX_PROJECT_JKG_SCAN",
    "MAX_PROJECT_MEMORY_SCAN",
    "ProjectSummary",
    "list_projects",
    "paginate_projects",
]