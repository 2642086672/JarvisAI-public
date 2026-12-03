"""Exception handlers translating domain and framework errors into JSON.

Responses never include tracebacks, SQL, file paths, or the API token.
"""
from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import ValidationError as PydanticValidationError
from sqlalchemy.exc import SQLAlchemyError

from ..core.errors import JmeError
from ..jmr.errors import JMRError

logger = logging.getLogger("jme")


def _envelope(code: str, message: str, details=None) -> dict:
    return {"error": {"code": code, "message": message, "details": details}}


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(JmeError)
    async def _handle_jme_error(request: Request, exc: JmeError) -> JSONResponse:
        if exc.status_code >= 500:
            logger.error("Handled error %s: %s", exc.code, exc.message)
        return JSONResponse(
            status_code=exc.status_code,
            content=_envelope(exc.code, exc.message, exc.detail or None),
        )

    @app.exception_handler(JMRError)
    async def _handle_jmr_error(request: Request, exc: JMRError) -> JSONResponse:
        # JMR errors are domain conflicts by default (409); missing dependencies
        # and stale sources keep their explicit code and message. No SQL,
        # content or traceback is reflected.
        if exc.status_code >= 500:
            logger.error("Handled JMR error %s: %s", exc.code, exc.message)
        return JSONResponse(
            status_code=exc.status_code,
            content=_envelope(exc.code, exc.message, exc.detail or None),
        )

    @app.exception_handler(RequestValidationError)
    async def _handle_validation(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        # Only location and message are echoed; request bodies are never
        # reflected back so stored content cannot leak through an error.
        errors = [
            {"loc": list(error.get("loc", [])), "msg": error.get("msg", "")}
            for error in exc.errors()
        ]
        return JSONResponse(
            status_code=422,
            content=_envelope("validation_error", "Request validation failed", errors),
        )

    @app.exception_handler(PydanticValidationError)
    async def _handle_pydantic(
        request: Request, exc: PydanticValidationError
    ) -> JSONResponse:
        errors = [
            {"loc": list(error.get("loc", [])), "msg": error.get("msg", "")}
            for error in exc.errors()
        ]
        return JSONResponse(
            status_code=422,
            content=_envelope("validation_error", "Request validation failed", errors),
        )

    @app.exception_handler(SQLAlchemyError)
    async def _handle_database(
        request: Request, exc: SQLAlchemyError
    ) -> JSONResponse:
        logger.exception("Database failure")
        return JSONResponse(
            status_code=503,
            content=_envelope("database_error", "Database operation failed"),
        )

    @app.exception_handler(Exception)
    async def _handle_unexpected(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled exception")
        return JSONResponse(
            status_code=500,
            content=_envelope("internal_error", "Internal server error"),
        )
