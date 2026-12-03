"""Run lifecycle: state machine, per-workspace write lock and bounded event buffer."""

from __future__ import annotations

import os
import threading
import uuid
from collections import deque
from datetime import datetime, timezone
from typing import Any

from adapters.base import ApprovalUnsupported, BRIDGE_EXIT_EVENT, PcAgentAdapter
from audit import AuditLog
from errors import BridgeError

ACTIVE_STATES = frozenset({"queued", "running", "awaiting_approval"})
TERMINAL_STATES = frozenset({"completed", "failed", "cancelled"})
EVENT_BUFFER = 200
MAX_RUNS = 200
LIST_LIMIT = 50


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class Run:
    def __init__(
        self,
        run_id: str,
        workspace_id: str,
        lock_key: str,
        agent: str,
        session_id: str | None,
        adapter: PcAgentAdapter,
    ) -> None:
        self.id = run_id
        self.workspace_id = workspace_id
        self.lock_key = lock_key
        self.agent = agent
        self.session_id = session_id
        self.adapter = adapter
        self.state = "queued"
        self.created_at = _now()
        self.finished_at: str | None = None
        self.exit_code: Any = None
        self.error_code: str | None = None
        self.cancel_requested = False
        self.handle: Any = None
        self.events: deque[dict] = deque(maxlen=EVENT_BUFFER)
        self.seq = 0


class RunManager:
    def __init__(self, audit: AuditLog) -> None:
        self._cond = threading.Condition()
        self._audit = audit
        self._runs: dict[str, Run] = {}
        self._locks: dict[str, str] = {}

    def start_run(
        self,
        workspace_id: str,
        real_dir: str,
        prompt: str,
        session_id: str | None,
        agent: str,
        adapter: PcAgentAdapter,
    ) -> dict:
        lock_key = os.path.normcase(real_dir)
        with self._cond:
            if lock_key in self._locks:
                self._audit.record("run.create", workspace_id, None, "workspace_busy")
                raise BridgeError(409, "workspace_busy", "该项目已有运行中的任务")
            run = Run(uuid.uuid4().hex, workspace_id, lock_key, agent, session_id, adapter)
            run.state = "running"
            self._locks[lock_key] = run.id
            self._runs[run.id] = run
            self._prune_locked()
        self._audit.record("run.create", workspace_id, run.id, "running")
        try:
            handle = adapter.start_or_continue_run(
                run.id,
                real_dir,
                prompt,
                session_id,
                lambda event: self._on_event(run.id, event),
            )
        except Exception:
            self._finalize(run.id, "failed", None, "run_start_failed")
            raise BridgeError(500, "run_start_failed", "无法启动 agent 进程")
        cancel_now = False
        with self._cond:
            run.handle = handle
            cancel_now = run.cancel_requested and run.state in ACTIVE_STATES
            snapshot = self._snapshot_locked(run)
        if cancel_now:
            adapter.cancel_run(handle)
        return snapshot

    def request_cancel(self, run_id: str) -> dict:
        with self._cond:
            run = self._get_locked(run_id)
            if run.state not in ACTIVE_STATES:
                raise BridgeError(409, "run_not_active", "运行已结束")
            run.cancel_requested = True
            handle = run.handle
            adapter = run.adapter
            workspace_id = run.workspace_id
        if handle is not None:
            adapter.cancel_run(handle)
        self._audit.record("run.cancel", workspace_id, run_id, "requested")
        with self._cond:
            return self._snapshot_locked(run)

    def submit_approval(self, run_id: str, approval_id: str, decision: str) -> None:
        with self._cond:
            run = self._get_locked(run_id)
            if run.state not in ACTIVE_STATES:
                raise BridgeError(409, "run_not_active", "运行已结束")
            adapter = run.adapter
            handle = run.handle
            workspace_id = run.workspace_id
        try:
            adapter.submit_approval(handle, approval_id, decision)
        except ApprovalUnsupported:
            self._audit.record("run.approve", workspace_id, run_id, "approval_channel_unsupported")
            raise BridgeError(501, "approval_channel_unsupported", "当前 agent 无已验证的审批通道")
        self._audit.record("run.approve", workspace_id, run_id, "accepted")

    def get(self, run_id: str) -> dict:
        with self._cond:
            return self._snapshot_locked(self._get_locked(run_id), with_log=True)

    def list_recent(self, limit: int = LIST_LIMIT) -> list[dict]:
        with self._cond:
            runs = list(self._runs.values())[-limit:]
            return [self._snapshot_locked(run) for run in reversed(runs)]

    def wait_terminal(self, run_id: str, timeout: float) -> bool:
        with self._cond:
            run = self._get_locked(run_id)
            return self._cond.wait_for(lambda: run.state in TERMINAL_STATES, timeout=timeout)

    def _on_event(self, run_id: str, event: dict) -> None:
        with self._cond:
            run = self._runs.get(run_id)
            if run is None:
                return
            run.seq += 1
            run.events.append({"seq": run.seq, "at": _now(), "event": event})
            if run.state not in ACTIVE_STATES or not _is_exit(event):
                return
            exit_code = event.get("exit_code")
            if run.cancel_requested:
                state, error_code = "cancelled", None
            elif event.get("timed_out"):
                state, error_code = "failed", "timeout"
            elif exit_code == 0:
                state, error_code = "completed", None
            else:
                state, error_code = "failed", "process_failed"
            self._finalize_locked(run, state, exit_code, error_code)

    def _finalize(self, run_id: str, state: str, exit_code: Any, error_code: str | None) -> None:
        with self._cond:
            run = self._runs.get(run_id)
            if run is not None and run.state in ACTIVE_STATES:
                self._finalize_locked(run, state, exit_code, error_code)

    def _finalize_locked(self, run: Run, state: str, exit_code: Any, error_code: str | None) -> None:
        run.state = state
        run.exit_code = exit_code
        run.error_code = error_code
        run.finished_at = _now()
        if self._locks.get(run.lock_key) == run.id:
            del self._locks[run.lock_key]
        self._audit.record("run.finish", run.workspace_id, run.id, state)
        self._cond.notify_all()

    def _get_locked(self, run_id: str) -> Run:
        run = self._runs.get(run_id)
        if run is None:
            raise BridgeError(404, "run_not_found", "运行不存在")
        return run

    def _prune_locked(self) -> None:
        for run_id, run in list(self._runs.items()):
            if len(self._runs) <= MAX_RUNS:
                break
            if run.state in TERMINAL_STATES:
                del self._runs[run_id]

    def _snapshot_locked(self, run: Run, with_log: bool = False) -> dict:
        data: dict[str, Any] = {
            "run_id": run.id,
            "workspace_id": run.workspace_id,
            "agent": run.agent,
            "status": run.state,
            "session_id": run.session_id,
            "created_at": run.created_at,
            "finished_at": run.finished_at,
            "exit_code": run.exit_code,
            "error_code": run.error_code,
            "cancel_requested": run.cancel_requested,
        }
        if with_log:
            data["log_tail"] = list(run.events)
        return data


def _is_exit(event: Any) -> bool:
    return isinstance(event, dict) and event.get("type") == BRIDGE_EXIT_EVENT
