"""OpenCode CLI adapter: `opencode-cli run --format json`, JSON Lines on stdout."""

from __future__ import annotations

import json
import os
import re
import signal
import subprocess
import threading
from typing import Any

from .base import BRIDGE_EXIT_EVENT, ApprovalUnsupported, EventCallback

CLI_ENV = "OPENCODE_CLI"
DEFAULT_CLI = r"C:\Users\Administrator\AppData\Local\Programs\ai.opencode.desktop\resources\opencode-cli.exe"
DEFAULT_TIMEOUT = 1800
LIST_TIMEOUT = 30
TREE_KILL_TIMEOUT = 30
POSIX_KILL_GRACE = 5
RAW_LINE_LIMIT = 4000
SESSION_ID_RE = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$")


class OpenCodeRunHandle:
    def __init__(self, run_id: str, proc: subprocess.Popen) -> None:
        self.run_id = run_id
        self.proc = proc
        self.cancel_requested = False
        self.timed_out = False
        self.timer: threading.Timer | None = None


class OpenCodeAdapter:
    agent_type = "opencode"

    def __init__(self, cli_path: str | None = None, timeout: float = DEFAULT_TIMEOUT) -> None:
        self._cli = cli_path or os.environ.get(CLI_ENV) or DEFAULT_CLI
        self._timeout = timeout

    @property
    def cli_path(self) -> str:
        return self._cli

    def is_available(self) -> bool:
        return os.path.isfile(self._cli)

    def list_sessions(self, workspace_path: str) -> list[dict]:
        proc = subprocess.run(
            [self._cli, "session", "list", "--format", "json", "-n", "50"],
            cwd=workspace_path,
            shell=False,
            capture_output=True,
            timeout=LIST_TIMEOUT,
            check=False,
        )
        if proc.returncode != 0:
            return []
        try:
            data = json.loads(proc.stdout.decode("utf-8", errors="replace"))
        except ValueError:
            return []
        return data if isinstance(data, list) else []

    def start_or_continue_run(
        self,
        run_id: str,
        workspace_path: str,
        prompt: str,
        session_id: str | None,
        on_event: EventCallback,
    ) -> OpenCodeRunHandle:
        argv = [self._cli, "run", "--format", "json", "--title", f"jarvis-bridge-{run_id[:12]}"]
        if session_id is not None:
            if not SESSION_ID_RE.match(session_id):
                raise ValueError("session_id 格式非法")
            argv += ["--session", session_id]
        argv += ["--", prompt]
        popen_kwargs: dict[str, Any] = {}
        if os.name != "nt":
            popen_kwargs["start_new_session"] = True
        proc = subprocess.Popen(
            argv,
            cwd=workspace_path,
            shell=False,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            **popen_kwargs,
        )
        handle = OpenCodeRunHandle(run_id, proc)
        handle.timer = threading.Timer(self._timeout, self._on_timeout, args=(handle,))
        handle.timer.daemon = True
        handle.timer.start()
        threading.Thread(
            target=self._pump,
            args=(handle, on_event),
            name=f"opencode-pump-{run_id[:8]}",
            daemon=True,
        ).start()
        return handle

    def cancel_run(self, handle: OpenCodeRunHandle) -> None:
        handle.cancel_requested = True
        if handle.proc.poll() is None:
            _kill_tree(handle.proc.pid)

    def submit_approval(self, handle: Any, approval_id: str, decision: str) -> None:
        raise ApprovalUnsupported("opencode run 没有已验证的权限回复通道")

    def _on_timeout(self, handle: OpenCodeRunHandle) -> None:
        if handle.proc.poll() is None:
            handle.timed_out = True
            _kill_tree(handle.proc.pid)

    def _pump(self, handle: OpenCodeRunHandle, on_event: EventCallback) -> None:
        try:
            for raw in handle.proc.stdout:
                line = raw.decode("utf-8", errors="replace").strip()
                if not line:
                    continue
                try:
                    on_event(_parse_line(line))
                except Exception:
                    # A callback failure must not stop draining stdout, or the child blocks on a full pipe.
                    continue
        finally:
            return_code = handle.proc.wait()
            if handle.timer is not None:
                handle.timer.cancel()
            on_event(
                {
                    "type": BRIDGE_EXIT_EVENT,
                    "exit_code": return_code,
                    "timed_out": handle.timed_out,
                    "cancelled": handle.cancel_requested,
                }
            )


def _parse_line(line: str) -> dict:
    try:
        value = json.loads(line)
    except ValueError:
        return {"type": "raw", "text": line[:RAW_LINE_LIMIT]}
    if isinstance(value, dict):
        return value
    return {"type": "raw", "text": line[:RAW_LINE_LIMIT]}


def _tree_kill_argv(pid: int) -> list[str]:
    return ["taskkill", "/T", "/F", "/PID", str(pid)]


def _kill_tree(pid: int) -> None:
    if os.name == "nt":
        try:
            subprocess.run(
                _tree_kill_argv(pid),
                shell=False,
                capture_output=True,
                timeout=TREE_KILL_TIMEOUT,
                check=False,
            )
        except (OSError, subprocess.SubprocessError):
            pass
        return
    try:
        os.killpg(pid, signal.SIGTERM)
    except (ProcessLookupError, PermissionError):
        return
    force = threading.Timer(POSIX_KILL_GRACE, _force_kill_group, args=(pid,))
    force.daemon = True
    force.start()


def _force_kill_group(pid: int) -> None:
    try:
        os.killpg(pid, signal.SIGKILL)
    except (ProcessLookupError, PermissionError):
        pass
