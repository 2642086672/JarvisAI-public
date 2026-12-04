"""Claude Code CLI adapter (``claude -p <prompt>``).

On Windows the CLI is a Node shim, so ``claude.cmd`` is the real entry point;
``claude`` (the POSIX wrapper) is kept first for macOS/Linux compatibility.
"""
from __future__ import annotations

import re
from typing import List, Optional

from .base import BaseAdapter, RunOptions, resolve_executable

_SESSION_ID_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,128}$")


class ClaudeCodeAdapter(BaseAdapter):
    name = "claude_code"
    label = "Claude Code"
    binary_names = ("claude", "claude-code")
    version_args = ("--version",)
    notes = "claude -p <prompt>（print 模式，非交互）"
    supports_resume = True

    def resolve_binary(self) -> Optional[str]:
        return resolve_executable(self.binary_names)

    def build_command(self, prompt: str, workspace: str, options: RunOptions) -> List[str]:
        argv = ["claude", "-p", prompt]
        model = self._validated_model(options)
        if model:
            argv += ["--model", model]
        native_id = (options.extra or {}).get("native_session_id")
        if isinstance(native_id, str) and _SESSION_ID_RE.match(native_id.strip()):
            argv += ["--resume", native_id.strip()]
        return argv
