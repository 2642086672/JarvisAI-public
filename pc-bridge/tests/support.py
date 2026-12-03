"""Shared fixtures: fake adapter, temp layout and an in-process HTTP server. Never touches the real ~/.jarvis-bridge."""

from __future__ import annotations

import http.client
import json
import os
import secrets
import shutil
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path

from adapters.base import BRIDGE_EXIT_EVENT, ApprovalUnsupported
from audit import AuditLog
from config import load_or_create_token
from server import BridgeApp, create_server

# Root temp dirs at the canonical path: on macOS TMPDIR sits under /var, which is a
# symlink, and the workspace guard correctly refuses symlinked path components.
TEST_TMP_ROOT = Path(os.path.realpath(tempfile.gettempdir()))


def make_temp_dir(prefix: str) -> Path:
    """Temp dir rooted at the canonical path so no path component is a symlink."""
    return Path(tempfile.mkdtemp(prefix=prefix, dir=str(TEST_TMP_ROOT)))


class FakeHandle:
    def __init__(self, run_id: str) -> None:
        self.run_id = run_id
        self.stop = threading.Event()


class FakeAdapter:
    """Stands in for OpenCodeAdapter. behaviour: complete | fail | block."""

    agent_type = "fake"

    def __init__(self, behaviour: str = "complete") -> None:
        self.behaviour = behaviour
        self.available = True
        self.started: list[dict] = []
        self.cancelled: list[str] = []
        self._lock = threading.Lock()

    def is_available(self) -> bool:
        return self.available

    def list_sessions(self, workspace_path: str) -> list[dict]:
        return []

    def start_or_continue_run(self, run_id, workspace_path, prompt, session_id, on_event):
        handle = FakeHandle(run_id)
        with self._lock:
            self.started.append(
                {"run_id": run_id, "workspace_path": workspace_path, "prompt": prompt, "session_id": session_id}
            )
        threading.Thread(target=self._run, args=(handle, on_event), daemon=True).start()
        return handle

    def _run(self, handle: FakeHandle, on_event) -> None:
        on_event({"type": "step_start", "sessionID": "ses_fake", "timestamp": 1})
        on_event({"type": "future_event", "payload": {"k": "v"}})
        if self.behaviour == "block":
            handle.stop.wait(10)
            on_event({"type": BRIDGE_EXIT_EVENT, "exit_code": -15, "timed_out": False})
            return
        exit_code = 1 if self.behaviour == "fail" else 0
        on_event({"type": BRIDGE_EXIT_EVENT, "exit_code": exit_code, "timed_out": False})

    def cancel_run(self, handle: FakeHandle) -> None:
        with self._lock:
            self.cancelled.append(handle.run_id)
        handle.stop.set()

    def submit_approval(self, handle, approval_id: str, decision: str) -> None:
        raise ApprovalUnsupported("fake adapter has no approval channel")


def make_dir_link(link: Path, target: Path) -> None:
    """Create a directory symlink, falling back to an NTFS junction on Windows without symlink privilege."""
    try:
        link.symlink_to(target, target_is_directory=True)
    except OSError:
        subprocess.run(["cmd", "/c", "mklink", "/J", str(link), str(target)], shell=False, check=True,
                       capture_output=True)


class BridgeTestCase(unittest.TestCase):
    # Optional: point the read-only CC Switch routes at a fixture database.
    cc_switch_db_path: str | None = None

    def setUp(self) -> None:
        self.tmp = make_temp_dir("pcbridge-test-")
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.home = self.tmp / "home"
        self.home.mkdir()
        self.outside = self.tmp / "outside"
        self.outside.mkdir()
        self.project = self.tmp / "workspaces" / "proj"
        self.project.mkdir(parents=True)
        self.dotdot_target = self.project.parent / "proj" / ".." / "outside"
        self.linked = self.tmp / "workspaces" / "linked"
        make_dir_link(self.linked, self.outside)
        self.token = load_or_create_token(self.home)
        self.audit = AuditLog(self.home / "audit.jsonl")
        self.adapter = FakeAdapter()
        workspaces = [
            {"id": "proj", "name": "Project", "path": str(self.project), "default_agent": "opencode"},
            {"id": "dotdot", "name": "Dotdot", "path": str(self.dotdot_target), "default_agent": "opencode"},
            {"id": "linked", "name": "Linked", "path": str(self.linked), "default_agent": "opencode"},
            {"id": "gone", "name": "Gone", "path": str(self.tmp / "missing"), "default_agent": "opencode"},
        ]
        self.app = BridgeApp(
            workspaces,
            self.token,
            self.audit,
            adapter_factories={"opencode": lambda: self.adapter, "codex": None, "workbuddy": None},
            cc_switch_db_path=self.cc_switch_db_path,
        )
        self.server = create_server(self.app, "127.0.0.1", 0)
        self.port = self.server.server_address[1]
        thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(self._stop_server, thread)

    def _stop_server(self, thread: threading.Thread) -> None:
        self.server.shutdown()
        self.server.server_close()
        thread.join(timeout=5)

    def request(self, method: str, path: str, body=None, token: str | None = None, raw: bytes | None = None,
                auth_header: str | None = None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=15)
        headers = {}
        if auth_header is not None:
            headers["Authorization"] = auth_header
        elif token is not None:
            headers["Authorization"] = f"Bearer {token}"
        payload = raw
        if body is not None:
            payload = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if payload is not None:
            headers["Content-Length"] = str(len(payload))
        conn.request(method, path, body=payload, headers=headers)
        response = conn.getresponse()
        data = response.read()
        conn.close()
        parsed = json.loads(data.decode("utf-8")) if data else None
        return response.status, parsed

    def auth(self, method: str, path: str, body=None):
        return self.request(method, path, body=body, token=self.token)

    def start_run(self, workspace: str = "proj", prompt: str = "hello", session_id=None):
        body = {"workspace_id": workspace, "prompt": prompt}
        if session_id is not None:
            body["session_id"] = session_id
        return self.auth("POST", "/api/v1/bridge/runs", body)

    def wait_terminal(self, run_id: str, timeout: float = 10) -> None:
        self.assertTrue(self.app.runs.wait_terminal(run_id, timeout), "run did not reach a terminal state")
