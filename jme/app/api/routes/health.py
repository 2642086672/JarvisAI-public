"""Health check endpoint (unauthenticated by design)."""
from __future__ import annotations

from fastapi import APIRouter, Depends

from ..deps import get_container
from ...container import Container
from ...schemas.system import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def health(container: Container = Depends(get_container)) -> HealthResponse:
    return container.system_service.health()
