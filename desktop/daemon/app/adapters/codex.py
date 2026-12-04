"""Codex CLI adapter (``codex exec <prompt>``)."""
from __future__ import annotations

import re
from typing import List, Optional

from .base import BaseAdapter, RunOptions, resolve_executable

_SESSION_ID_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,128}$")


class CodexAdapter(BaseAdapter):
    name = "codex"
    label = "Codex CLI"
    binary_names = ("codex",)
    version_args = ("--version",)
    notes = "codex exec <prompt>；本机未安装时状态显示 missing"
    supports_resume = True

    def resolve_binary(self) -> Optional[str]:
        return resolve_executable(self.binary_names)

    def build_command(self, prompt: str, workspace: str, options: RunOptions) -> List[str]:
        native_id = (options.extra or {}).get("native_session_id")
        if isinstance(native_id, str) and _SESSION_ID_RE.match(native_id.strip()):
            argv = ["codex", "exec", "resume", native_id.strip()]
        else:
            argv = ["codex", "exec"]
        model = self._validated_model(options)
        if model:
            argv += ["--model", model]
        argv.append(prompt)
        return argv
