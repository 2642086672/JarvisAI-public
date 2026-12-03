"""Read-only MCE HTTP surface (MCE-01A / MCE-01B).

Three endpoints, all registered under the shared token dependency in
``app.main``:

* ``GET  /api/v1/mce/status``  — diagnostic, never raises;
* ``GET  /api/v1/mce/projects`` — read-only project index (MCE-01B);
* ``POST /api/v1/mce/resolve`` — one bounded, read-only reconstruction.

The module deliberately imports **no** MCE core service at import time: it
speaks to ``container.mce_adapter``, which is itself lazy. Importing this
router therefore opens no database connection and installs no schema. This
mirrors the JKG router's startup-safety contract.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from ...container import Container
from ...schemas.common import ListEnvelope
from ...schemas.mce import (
    MceProjectSummary,
    MceResolveRequest,
    MceResolveResponse,
    MceStatusResponse,
    resolution_payload,
)
from ...schemas.memory import build_page_meta
from ..deps import get_container

router = APIRouter(tags=["mce"])


@router.get("/status", response_model=MceStatusResponse)
def mce_status(container: Container = Depends(get_container)) -> MceStatusResponse:
    return MceStatusResponse.model_validate(container.mce_adapter.status())


@router.get("/projects", response_model=ListEnvelope[MceProjectSummary])
def mce_projects(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    container: Container = Depends(get_container),
) -> ListEnvelope[MceProjectSummary]:
    """The read-only project index: ids, labels, counts, last activity."""
    projects, total = container.mce_adapter.list_projects(
        page=page, page_size=page_size
    )
    return ListEnvelope(
        data=[
            MceProjectSummary(
                project_id=project.project_id,
                display_name=project.display_name,
                memory_count=project.memory_count,
                last_active_at=project.last_active_at,
            )
            for project in projects
        ],
        meta=build_page_meta(page, page_size, total),
    )


@router.post("/resolve", response_model=MceResolveResponse)
def resolve_project_context(
    payload: MceResolveRequest,
    container: Container = Depends(get_container),
) -> MceResolveResponse:
    result = container.mce_adapter.resolve(
        project_id=payload.project_id,
        query=payload.query,
        max_tokens=payload.max_tokens,
        max_items=payload.limit,
        include_jkg=payload.include_jkg,
        include_superseded=payload.include_superseded,
    )
    return MceResolveResponse.model_validate(resolution_payload(result))
