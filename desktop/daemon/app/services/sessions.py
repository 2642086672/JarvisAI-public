"""Remote project + agent conversation surface for the phone (modules B/D).

The engine already knows how to run one agent process in one workspace. What the
phone needs is a *conversation*, not a process: pick a project, see which agents
can run there, keep talking with ``session_id`` continuity, and approve risky
steps without re-reading JSON.

This module adds that layer without touching the engine's state machine:

* ``GET  /api/v1/bridge/projects``
      one entry per authorized workspace, each with its own agent list (probed,
      not assumed) and its busy/lock state, so the phone's picker can be honest.
* ``GET  /api/v1/bridge/projects/{project_id}``
      one project in detail (agents, git summary, current run).
* ``POST /api/v1/bridge/projects/{project_id}/messages``
      send a message. With no ``session_id`` a conversation is created; with one,
      the message is appended and the *same* project/agent pairing is enforced.
* ``GET  /api/v1/bridge/sessions`` / ``GET /api/v1/bridge/sessions/{id}``
      list and inspect conversations (transcript + last run).
* ``POST /api/v1/bridge/sessions/{id}/runs``
      execute the next turn (delegates to the engine, keeping PB-1 intact).

Transcript persistence
----------------------
Sessions live in ``~/.jarvis-desktop/sessions.json`` (atomic, ``0600``) so a
daemon restart does not erase what the operator said. They are *not* the JME:
memory is long-term, sessions are transport-level conversation state, and mixing
them would let a chat transcript leak into memory retrieval.

Continuity is honest: each CLI here is invoked non-interactively, so ``--resume``
is only passed for adapters that declare it. The transcript is the authoritative
record of the conversation either way, and ``next_prompt`` carries the recent
turns so a stateless CLI still answers in context.
"""
from __future__ import annotations

import json
import re
import secrets
import threading
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from ..config import atomic_write_private

SESSIONS_FILENAME = "sessions.json"
MAX_SESSIONS = 64
MAX_TURNS = 40
MAX_MESSAGE = 20_000
MAX_TITLE = 80
SESSION_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
#: How many previous turns are folded into ``next_prompt`` for stateless CLIs.
CONTEXT_TURNS = 6


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


class SessionError(Exception):
    """Failure carrying the HTTP status the router returns."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = int(status)
        self.code = code
        self.message = message


@dataclass
class Turn:
    role: str  # "user" | "agent"
    text: str
    at: str
    run_id: Optional[str] = None
    status: Optional[str] = None


@dataclass
class Session:
    session_id: str
    project_id: str
    agent: str
    title: str
    created_at: str
    updated_at: str
    turns: List[Turn] = field(default_factory=list)
    last_run_id: Optional[str] = None

    def public(self, with_turns: bool = True) -> Dict[str, Any]:
        data: Dict[str, Any] = {
            "session_id": self.session_id,
            "project_id": self.project_id,
            "agent": self.agent,
            "title": self.title,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
            "turn_count": len(self.turns),
            "last_run_id": self.last_run_id,
        }
        if with_turns:
            data["turns"] = [asdict(turn) for turn in self.turns[-MAX_TURNS:]]
        return data


class SessionStore:
    """Thread-safe, on-disk conversation transcripts."""

    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self._lock = threading.RLock()
        self._sessions: Dict[str, Session] = {}
        self._load()

    # ------------------------------------------------------------------ storage
    def _load(self) -> None:
        if not self.path.exists():
            return
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            # Corrupt transcripts must not stop the daemon from starting; the file
            # is left on disk for inspection rather than silently overwritten.
            return
        items = raw.get("sessions") if isinstance(raw, dict) else None
        if not isinstance(items, list):
            return
        for item in items:
            if not isinstance(item, dict):
                continue
            try:
                turns = [
                    Turn(
                        role=str(entry.get("role") or "user"),
                        text=str(entry.get("text") or "")[:MAX_MESSAGE],
                        at=str(entry.get("at") or utc_now()),
                        run_id=(str(entry["run_id"]) if entry.get("run_id") else None),
                        status=(str(entry["status"]) if entry.get("status") else None),
                    )
                    for entry in (item.get("turns") or [])
                    if isinstance(entry, dict)
                ]
                session = Session(
                    session_id=str(item["session_id"]),
                    project_id=str(item["project_id"]),
                    agent=str(item.get("agent") or ""),
                    title=str(item.get("title") or "")[:MAX_TITLE],
                    created_at=str(item.get("created_at") or utc_now()),
                    updated_at=str(item.get("updated_at") or utc_now()),
                    turns=turns,
                    last_run_id=(str(item["last_run_id"]) if item.get("last_run_id") else None),
                )
            except KeyError:
                continue
            self._sessions[session.session_id] = session

    def _save_locked(self) -> None:
        payload = {
            "version": 1,
            "sessions": [
                {
                    **{key: value for key, value in asdict(session).items() if key != "turns"},
                    "turns": [asdict(turn) for turn in session.turns],
                }
                for session in self._sessions.values()
            ],
        }
        atomic_write_private(
            self.path,
            json.dumps(payload, indent=2, ensure_ascii=False) + "\n",
        )

    # ------------------------------------------------------------------- mutate
    def create(self, project_id: str, agent: str, first_message: str = "") -> Session:
        now = utc_now()
        session = Session(
            session_id=secrets.token_hex(8),
            project_id=str(project_id or ""),
            agent=str(agent or ""),
            title=(first_message or "").strip().splitlines()[0][:MAX_TITLE] if first_message else "新会话",
            created_at=now,
            updated_at=now,
        )
        with self._lock:
            self._sessions[session.session_id] = session
            while len(self._sessions) > MAX_SESSIONS:
                oldest = min(self._sessions.values(), key=lambda item: item.updated_at)
                self._sessions.pop(oldest.session_id, None)
            self._save_locked()
        return session

    def append_turn(
        self,
        session_id: str,
        role: str,
        text: str,
        run_id: Optional[str] = None,
        status: Optional[str] = None,
    ) -> Turn:
        turn = Turn(role=role, text=str(text or "")[:MAX_MESSAGE], at=utc_now(), run_id=run_id, status=status)
        with self._lock:
            session = self._sessions.get(str(session_id or ""))
            if session is None:
                raise SessionError(404, "session_not_found", "会话不存在或已过期")
            session.turns.append(turn)
            if len(session.turns) > MAX_TURNS * 4:
                session.turns = session.turns[-MAX_TURNS * 4 :]
            session.updated_at = turn.at
            if run_id:
                session.last_run_id = run_id
            if not session.title or session.title == "新会话":
                session.title = turn.text.strip().splitlines()[0][:MAX_TITLE] or session.title
            self._save_locked()
        return turn

    def touch_run(self, session_id: str, run_id: str, status: str, output: str = "") -> None:
        with self._lock:
            session = self._sessions.get(str(session_id or ""))
            if session is None:
                return
            session.last_run_id = run_id
            session.updated_at = utc_now()
            if output:
                session.turns.append(
                    Turn(role="agent", text=output[:MAX_MESSAGE], at=utc_now(), run_id=run_id, status=status)
                )
            self._save_locked()

    # --------------------------------------------------------------------- read
    def get(self, session_id: str) -> Session:
        with self._lock:
            session = self._sessions.get(str(session_id or ""))
            if session is None:
                raise SessionError(404, "session_not_found", "会话不存在或已过期")
            return session

    def list_for_project(self, project_id: str, limit: int = 20) -> List[Session]:
        with self._lock:
            items = [
                session
                for session in self._sessions.values()
                if not project_id or session.project_id == str(project_id)
            ]
            return sorted(items, key=lambda item: item.updated_at, reverse=True)[: max(1, min(limit, 100))]

    def delete(self, session_id: str) -> bool:
        with self._lock:
            removed = self._sessions.pop(str(session_id or ""), None)
            if removed is None:
                return False
            self._save_locked()
        return True


def build_context_prompt(session: Session, message: str) -> str:
    """Fold recent turns into one prompt for a stateless CLI.

    Only ``user``/``agent`` text is included — never a run's raw log, which can be
    thousands of lines and would crowd out the actual conversation.

    The trailing user turn **is** the message being sent, so it is dropped before
    folding: keeping it would duplicate the instruction (once inside the transcript,
    once as the final question) and, on the very first turn of a session, would wrap
    the only instruction in boilerplate. That is not cosmetic — a CLI whose first
    argv token selects a subcommand would misread the boilerplate as one, and a fresh
    conversation would fail for no reason the operator could see.
    """
    turns = [turn for turn in session.turns if turn.text.strip()]
    if turns and turns[-1].role == "user" and turns[-1].text.strip() == str(message or "").strip():
        turns = turns[:-1]
    history = turns[-CONTEXT_TURNS * 2 :]
    if not history:
        return message
    lines = ["以下是本次会话最近的内容，仅用于保持上下文连续性："]
    for turn in history:
        speaker = "用户" if turn.role == "user" else "助手"
        lines.append(f"{speaker}: {turn.text.strip()[:2000]}")
    lines.append("")
    lines.append(f"用户: {message}")
    lines.append("助手:")
    return "\n".join(lines)


__all__ = [
    "SessionError",
    "SessionStore",
    "Session",
    "Turn",
    "SESSION_ID_RE",
    "SESSIONS_FILENAME",
    "build_context_prompt",
    "MAX_MESSAGE",
]
