"""Static routes for the JKG admin web console (JKG-WEB-ADMIN-01).

Design rules
------------
1. **Three explicit routes, no path parameter.** ``/jkg-admin``,
   ``/jkg-admin/``, ``/jkg-admin/app.js`` and ``/jkg-admin/styles.css`` are
   fixed strings, so there is no user-controlled path segment to traverse with.
   The containment check below is defence in depth for a monkeypatched
   ``STATIC_DIR``, not the primary control.
2. **Public shell, token-gated data.** The page is only HTML/CSS/JS. It carries
   no graph data and no token; every ``/api/v1/jkg/*`` call still goes through
   the shared ``X-API-Token`` dependency mounted in ``main.py``.
3. **No directory listing, no directory index.** A missing file is a plain-text
   404; the router never enumerates ``STATIC_DIR``.
4. **Fixed security headers.** ``no-store`` + ``nosniff`` + the page CSP, which
   also forbids inline script/style (the console ships as separate files).
"""
from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import FileResponse, PlainTextResponse

router = APIRouter(tags=["jkg-admin"], include_in_schema=False)

#: Static root of the console. Module level on purpose: a test can monkeypatch
#: ``jkg_admin.STATIC_DIR`` to a temporary directory without writing into the
#: application tree. ``app/api/routes/jkg_admin.py`` -> parents[2] is ``app/``.
STATIC_DIR = Path(__file__).resolve().parents[2] / "static" / "jkg_admin"

_SECURITY_HEADERS = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": (
        "default-src 'self'; script-src 'self'; style-src 'self'; "
        "connect-src 'self'; img-src 'self' data:; base-uri 'none'; "
        "form-action 'none'; frame-ancestors 'none'"
    ),
    "Referrer-Policy": "no-referrer",
}

_HTML = "text/html; charset=utf-8"
_JAVASCRIPT = "text/javascript; charset=utf-8"
_CSS = "text/css; charset=utf-8"


def _missing() -> PlainTextResponse:
    """Plain-text 404. Never reveal the filesystem path or list a directory."""
    return PlainTextResponse(
        "Not Found", status_code=404, headers=_SECURITY_HEADERS
    )


def _static_file(filename: str, media_type: str):
    """Serve one known file from ``STATIC_DIR`` or return the plain-text 404."""
    try:
        base = STATIC_DIR.resolve()
        path = (base / filename).resolve()
        if not path.is_relative_to(base) or not path.is_file():
            return _missing()
        return FileResponse(
            path, media_type=media_type, headers=dict(_SECURITY_HEADERS)
        )
    except OSError:
        # A missing root, an unreadable file or a broken link is "not found",
        # not a 500: the console is optional and must never break the app.
        return _missing()


@router.get("/jkg-admin", include_in_schema=False)
@router.get("/jkg-admin/", include_in_schema=False)
def jkg_admin_index():
    """The console shell (no data, no token)."""
    return _static_file("index.html", _HTML)


@router.get("/jkg-admin/app.js", include_in_schema=False)
def jkg_admin_script():
    """The console's single ES6 module/script."""
    return _static_file("app.js", _JAVASCRIPT)


@router.get("/jkg-admin/styles.css", include_in_schema=False)
def jkg_admin_styles():
    """The console stylesheet."""
    return _static_file("styles.css", _CSS)


__all__ = ["router", "STATIC_DIR"]