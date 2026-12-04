"""OpenCode CLI adapter (``opencode run <message>``).

Discovery order is identical on every platform — ``PATH`` first — and only the
Windows fallback differs: the desktop app installs its CLI under
``%LOCALAPPDATA%\\Programs\\ai.opencode.desktop\\resources\\opencode-cli.exe`` and
``npm i -g`` leaves ``opencode.cmd`` / ``opencode.ps1`` shims in ``%APPDATA%\\npm``.
Those roots are expanded from the environment at discovery time; no username is
ever hardcoded.
"""
from __future__ import annotations

import glob
import os
import re
import sys
from typing import List, Optional, Tuple

from .base import BaseAdapter, RunOptions, resolve_executable

_VERSION_NUM_RE = re.compile(r"\d+")
_SESSION_ID_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,128}$")


def _version_sort_key(path: str) -> Tuple[int, ...]:
    parent = os.path.basename(os.path.dirname(path))
    nums = [int(part) for part in _VERSION_NUM_RE.findall(parent)]
    return tuple(nums)


def _macos_desktop_opencode_cli() -> Optional[str]:
    """Prefer the OpenCode Desktop bundled CLI on macOS so its version matches ``opencode.db``."""
    if sys.platform != "darwin":
        return None
    home = os.environ.get("HOME") or os.path.expanduser("~")
    pattern = os.path.join(
        home,
        "Library",
        "Application Support",
        "ai.opencode.desktop",
        "cli",
        "*",
        "opencode-cli",
    )
    matches = [
        p
        for p in glob.glob(pattern)
        if os.path.isfile(p) and os.access(p, os.X_OK)
    ]
    if not matches:
        return None
    matches.sort(key=_version_sort_key, reverse=True)
    return matches[0]


class OpencodeAdapter(BaseAdapter):
    name = "opencode"
    label = "OpenCode"
    binary_names = ("opencode", "opencode-cli")
    version_args = ("--version",)
    notes = "opencode run <message…>，在本机会话内以非交互方式执行"
    supports_resume = True

    def resolve_binary(self) -> Optional[str]:
        return _macos_desktop_opencode_cli() or resolve_executable(self.binary_names)

    def build_command(self, prompt: str, workspace: str, options: RunOptions) -> List[str]:
        argv = ["opencode", "run"]
        model = self._validated_model(options)
        if model:
            argv += ["--model", model]
        native_id = (options.extra or {}).get("native_session_id")
        if isinstance(native_id, str) and _SESSION_ID_RE.match(native_id.strip()):
            argv += ["--session", native_id.strip()]
        argv.append(prompt)
        return argv
