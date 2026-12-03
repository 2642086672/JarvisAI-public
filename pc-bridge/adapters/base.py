"""PcAgentAdapter protocol shared by every local agent CLI adapter."""

from __future__ import annotations

from typing import Any, Callable, Protocol

BRIDGE_EXIT_EVENT = "bridge.exit"

EventCallback = Callable[[dict], None]


class ApprovalUnsupported(Exception):
    """Raised when the agent has no verified approval reply channel."""


class PcAgentAdapter(Protocol):
    agent_type: str

    def is_available(self) -> bool: ...

    def list_sessions(self, workspace_path: str) -> list[dict]: ...

    def start_or_continue_run(
        self,
        run_id: str,
        workspace_path: str,
        prompt: str,
        session_id: str | None,
        on_event: EventCallback,
    ) -> Any: ...

    def cancel_run(self, handle: Any) -> None: ...

    def submit_approval(self, handle: Any, approval_id: str, decision: str) -> None: ...
