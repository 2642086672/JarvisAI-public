"""FastAPI application factory and process entry point."""
from __future__ import annotations

import time
from contextlib import asynccontextmanager
from typing import Optional

import uvicorn
from fastapi import Depends, FastAPI
from starlette.middleware.cors import CORSMiddleware

from .api.deps import build_token_dependency
from .api.errors import register_exception_handlers
from .api.routes import (
    context_router,
    embedding_router,
    extraction_router,
    forget_memory_router,
    forget_request_router,
    governance_router,
    health_router,
    hybrid_router,
    jmr_router,
    jmr_auto_execute_router,
    lifecycle_router,
    memories_router,
    modification_memory_router,
    modification_request_router,
    overview_router,
    sources_router,
    system_router,
)
from .config import Settings, load_settings
from .container import Container
from .core.logging import configure_logging
from .database.connection import DatabaseManager


def create_app(
    settings: Optional[Settings] = None,
    manager: Optional[DatabaseManager] = None,
) -> FastAPI:
    """Build the FastAPI app and wire routers without opening any DB connection.

    P0-03 第一阶段：启动阶段禁止数据库初始化、迁移与索引重建。
    """
    settings = settings or load_settings()
    logger = configure_logging(settings.log_level, settings.api_token)
    if manager is None:
        manager = DatabaseManager(settings)
    started_at = time.monotonic()
    container = Container(
        settings=settings,
        manager=manager,
        logger=logger,
        started_at=started_at,
    )
    # P0 fix (independent review): "enabled but not activated". Accessing the
    # lazy governance property at STARTUP installs the P1 schema and calls
    # activate() BEFORE any request is served. Without this, the first request
    # (possibly a malicious write) would arrive with is_active() == False and
    # the connection/DBAPI gates would be a no-op.
    if bool(getattr(settings, "p1_governance_enabled", False)):
        _ = container.governance

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        yield
        container.close()
        manager.dispose()

    app = FastAPI(
        title="JME - Jarvis Memory Engine",
        version=settings.version,
        lifespan=lifespan,
    )
    app.state.container = container
    app.state.settings = settings

    if settings.cors_origins:
        # CORS stays disabled unless the operator explicitly lists origins.
        app.add_middleware(
            CORSMiddleware,
            allow_origins=list(settings.cors_origins),
            allow_credentials=True,
            allow_methods=["GET", "POST", "PATCH", "DELETE"],
            allow_headers=["Authorization", "X-API-Token", "Content-Type"],
        )

    register_exception_handlers(app)
    token_dependency = build_token_dependency(settings)

    app.include_router(health_router)
    # P1 unified governance surface. Always registered; endpoints that need an
    # active governance base return 409 until JME_P1_GOVERNANCE_ENABLED=1.
    app.include_router(
        governance_router,
        prefix="/api/v1/p1",
        dependencies=[Depends(token_dependency)],
    )
    if settings.lan_test:
        # The device-test page is only exposed in explicit LAN test mode; the
        # API underneath still requires the token.
        from .api.routes.lan_test import router as lan_test_router

        app.include_router(lan_test_router)
        logger.warning(
            "LAN TEST MODE enabled: binding %s:%s and exposing /api-test",
            settings.host,
            settings.port,
        )
    app.include_router(
        system_router,
        prefix="/api/v1",
        dependencies=[Depends(token_dependency)],
    )
    # JMR derived-memory surface. Registered outside /memories so it cannot be
    # captured by the CRUD `/{memory_id}` route. All endpoints are token-gated.
    app.include_router(
        jmr_router,
        prefix="/api/v1/jmr",
        dependencies=[Depends(token_dependency)],
    )
    app.include_router(
        embedding_router,
        prefix="/api/v1/embedding",
        dependencies=[Depends(token_dependency)],
    )
    # Extraction & hybrid routes are registered before the memory routes so that
    # /candidates, /extract, /hybrid-search, /index/* are not captured by /{memory_id}.
    # JME-MEMORY-OVERVIEW-01: /overview is a read-only summary endpoint and must
    # also be registered before the CRUD /{memory_id} route.
    app.include_router(
        overview_router,
        prefix="/api/v1/memories",
        dependencies=[Depends(token_dependency)],
    )
    app.include_router(
        context_router,
        prefix="/api/v1/memories",
        dependencies=[Depends(token_dependency)],
    )
    app.include_router(
        hybrid_router,
        prefix="/api/v1/memories",
        dependencies=[Depends(token_dependency)],
    )
    app.include_router(
        extraction_router,
        prefix="/api/v1/memories",
        dependencies=[Depends(token_dependency)],
    )
    # Lifecycle routes are registered before the CRUD memory router so that
    # /summaries, /corrections, /merges, /expiring, /archive-records, and the
    # per-memory sub-paths are not captured by /{memory_id}.
    app.include_router(
        lifecycle_router,
        prefix="/api/v1/memories",
        dependencies=[Depends(token_dependency)],
    )
    # JW-01 forget-request sub-resource, registered before the CRUD memory
    # router so /{memory_id}/forget-requests is not captured by /{memory_id}.
    app.include_router(
        forget_memory_router,
        prefix="/api/v1/memories",
        dependencies=[Depends(token_dependency)],
    )
    # JW-03 modification-request sub-resource, same ordering reason.
    app.include_router(
        modification_memory_router,
        prefix="/api/v1/memories",
        dependencies=[Depends(token_dependency)],
    )
    app.include_router(
        memories_router,
        prefix="/api/v1/memories",
        dependencies=[Depends(token_dependency)],
    )
    # JW-01 top-level forget-request collection (list / detail / approve / reject).
    app.include_router(
        forget_request_router,
        prefix="/api/v1/forget-requests",
        dependencies=[Depends(token_dependency)],
    )
    # JW-03 top-level modification-request collection.
    app.include_router(
        modification_request_router,
        prefix="/api/v1/modification-requests",
        dependencies=[Depends(token_dependency)],
    )
    app.include_router(
        sources_router,
        prefix="/api/v1/memory-sources",
        dependencies=[Depends(token_dependency)],
    )
    # R3: owner-controlled automatic JMR execution settings.
    app.include_router(
        jmr_auto_execute_router,
        prefix="/api/v1/jmr",
        dependencies=[Depends(token_dependency)],
    )
    # JKG-INT-03: read-only knowledge-graph surface. Registered last and
    # after /api/v1/jmr so no earlier route is shadowed. Every endpoint is
    # token-gated. Registration itself opens no connection and installs no
    # schema; GET /status is the only endpoint that answers while the graph is
    # disabled or its tables are absent.
    #
    # Imported here rather than at module scope on purpose: main.py's top-level
    # import block must not depend on JKG at all (JKG is an optional module and
    # touching it at import time would put its schema in the startup path).
    from .api.routes.jkg import router as jkg_router

    app.include_router(
        jkg_router,
        prefix="/api/v1/jkg",
        dependencies=[Depends(token_dependency)],
    )
    # JKG-WEB-ADMIN-01: the admin console's static shell. Deliberately public
    # (it contains no data and no token) and registered outside the LAN-test
    # switch so it works on loopback and LAN alike. Imported here for the same
    # reason as the JKG router: module scope must not pull in JKG.
    from .api.routes.jkg_admin import router as jkg_admin_router

    app.include_router(jkg_admin_router)
    # MCE-01A: read-only long-term project-context surface. Imported inside the
    # factory for the same reason as JKG: main.py's module-level imports must not
    # pull in a derived module, and registration itself must open no connection.
    from .api.routes.mce import router as mce_router

    app.include_router(
        mce_router,
        prefix="/api/v1/mce",
        dependencies=[Depends(token_dependency)],
    )
    return app


def main() -> None:
    settings = load_settings()
    configure_logging(settings.log_level, settings.api_token)
    uvicorn.run(
        create_app(settings),
        host=settings.host,
        port=settings.port,
        log_level=settings.log_level.lower(),
    )


if __name__ == "__main__":
    main()
