"""Bearer token comparison and workspace directory validation."""

from __future__ import annotations

import hmac
import os
from pathlib import Path

BEARER_PREFIX = "Bearer "


class PathForbidden(Exception):
    """Registered path contains '..', is a symlink/junction, or is not absolute (HTTP 403)."""


class PathMissing(Exception):
    """Registered path is valid but the directory does not exist (HTTP 404)."""


def token_matches(authorization: str | None, expected: str) -> bool:
    if not authorization or not authorization.startswith(BEARER_PREFIX):
        return False
    presented = authorization[len(BEARER_PREFIX):].strip()
    return hmac.compare_digest(presented.encode("utf-8"), expected.encode("utf-8"))


def resolve_workspace_dir(registered: str) -> str:
    """Return the canonical directory for a registered workspace or raise.

    The registered path must be absolute, must not contain '..' segments, and no
    component on the way may be a symlink or junction. Every component is checked on
    every request, so a link created after registration is still refused. Components
    are checked individually rather than comparing realpath, because Windows 8.3 short
    names (e.g. ADMINI~1) legitimately differ from their canonical form.
    """
    if not registered or not os.path.isabs(registered):
        raise PathForbidden("路径必须为绝对路径")
    segments = registered.replace("\\", "/").split("/")
    if ".." in segments:
        raise PathForbidden("路径包含 ..")
    normalized = os.path.normpath(registered)
    if _has_link_component(normalized):
        raise PathForbidden("路径包含符号链接或连接点")
    if not os.path.isdir(normalized):
        raise PathMissing("工作区目录不存在")
    return os.path.realpath(normalized)


def _has_link_component(normalized: str) -> bool:
    parts = Path(normalized).parts
    current = Path(parts[0])
    for part in parts[1:]:
        current = current / part
        if _is_link(str(current)):
            return True
    return False


def _is_link(path: str) -> bool:
    is_junction = getattr(os.path, "isjunction", None)
    if os.path.islink(path):
        return True
    return bool(is_junction and is_junction(path))
