"""Bridge home directory, config.json loading and token management."""

from __future__ import annotations

import json
import os
import re
import secrets
import subprocess
from pathlib import Path

HOME_ENV = "JARVIS_BRIDGE_HOME"
TOKEN_BYTES = 32
DEFAULT_HOST = "127.0.0.1"
ALL_INTERFACES = "0.0.0.0"
DEFAULT_PORT = 8788
WORKSPACE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
DEFAULT_AGENT = "opencode"


class ConfigError(Exception):
    pass


def bridge_home(override: str | None = None) -> Path:
    if override:
        return Path(override)
    env_value = os.environ.get(HOME_ENV)
    if env_value:
        return Path(env_value)
    return Path.home() / ".jarvis-bridge"


def ensure_home(home: Path) -> None:
    home.mkdir(parents=True, exist_ok=True)
    _restrict_acl(home, is_dir=True)


def load_workspaces(home: Path) -> list[dict]:
    path = home / "config.json"
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise ConfigError(f"config.json 无法读取: {type(exc).__name__}") from None
    if not isinstance(data, dict) or not isinstance(data.get("workspaces"), list):
        raise ConfigError("config.json 必须包含 workspaces 数组")
    workspaces: list[dict] = []
    seen: set[str] = set()
    for raw in data["workspaces"]:
        item = _validate_workspace(raw)
        if item["id"] in seen:
            raise ConfigError(f"workspace id 重复: {item['id']}")
        seen.add(item["id"])
        workspaces.append(item)
    return workspaces


def _validate_workspace(raw: object) -> dict:
    if not isinstance(raw, dict):
        raise ConfigError("workspace 条目必须是对象")
    ws_id = raw.get("id")
    if not isinstance(ws_id, str) or not WORKSPACE_ID_RE.match(ws_id):
        raise ConfigError("workspace id 非法（仅允许字母、数字、_ 与 -，最长 64）")
    path = raw.get("path")
    if not isinstance(path, str) or not os.path.isabs(path):
        raise ConfigError(f"workspace {ws_id} 的 path 必须为绝对路径")
    name = raw.get("name", ws_id)
    agent = raw.get("default_agent", DEFAULT_AGENT)
    if not isinstance(name, str) or not isinstance(agent, str):
        raise ConfigError(f"workspace {ws_id} 的 name/default_agent 必须为字符串")
    return {"id": ws_id, "name": name, "path": path, "default_agent": agent}


def load_or_create_token(home: Path) -> str:
    path = home / "token"
    if path.exists():
        existing = path.read_text(encoding="utf-8").strip()
        if existing:
            return existing
    token = secrets.token_urlsafe(TOKEN_BYTES)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(token + "\n")
    _restrict_acl(path, is_dir=False)
    return token


def _restrict_acl(path: Path, is_dir: bool) -> None:
    try:
        if os.name != "nt":
            os.chmod(path, 0o700 if is_dir else 0o600)
            return
        user = os.environ.get("USERNAME")
        if not user:
            return
        grant = f"{user}:(OI)(CI)F" if is_dir else f"{user}:F"
        subprocess.run(
            ["icacls", str(path), "/inheritance:r", "/grant:r", grant],
            shell=False,
            capture_output=True,
            timeout=20,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        pass
