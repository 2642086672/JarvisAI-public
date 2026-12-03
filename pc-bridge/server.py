"""HTTP surface for PC-BRIDGE-01 (contract section 2). Standard library only."""

from __future__ import annotations

import json
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import parse_qs, unquote, urlsplit

from adapters.registry import AdapterFactory, AgentNotImplemented, DEFAULT_FACTORIES, UnknownAgent, get_adapter
from audit import AuditLog
from cc_switch_usage import DEFAULT_DAYS, DEFAULT_LIMIT, APP_TYPE_RE, build_logs, build_summary
from config import WORKSPACE_ID_RE
from errors import BridgeError
from runs import RunManager
from security import PathForbidden, PathMissing, resolve_workspace_dir, token_matches
from workspaces import workspace_diff, workspace_info

VERSION = "0.1.0"
API_PREFIX = "/api/v1/bridge/"
MAX_BODY = 64 * 1024
MAX_PROMPT = 20000
MAX_APPROVAL_ID = 128
SESSION_ID_RE = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$")


def _error(code: str, message: str) -> dict:
    return {"error": {"code": code, "message": message}}


class BridgeApp:
    def __init__(
        self,
        workspaces: list[dict],
        token: str,
        audit: AuditLog,
        adapter_factories: dict[str, AdapterFactory | None] | None = None,
        cc_switch_db_path: str | None = None,
    ) -> None:
        self.workspace_list = list(workspaces)
        self._by_id = {ws["id"]: ws for ws in workspaces}
        self.token = token
        self.audit = audit
        self.runs = RunManager(audit)
        self.adapter_factories = DEFAULT_FACTORIES if adapter_factories is None else adapter_factories
        # None means "resolve from config.json / the OS default at request time".
        self.cc_switch_db_path = cc_switch_db_path

    def workspace(self, workspace_id: str) -> dict:
        ws = self._by_id.get(workspace_id) if WORKSPACE_ID_RE.match(workspace_id) else None
        if ws is None:
            raise BridgeError(404, "workspace_not_found", "工作区未登记")
        return ws

    def _resolve(self, ws: dict) -> str:
        try:
            return resolve_workspace_dir(ws["path"])
        except PathForbidden:
            raise BridgeError(403, "path_forbidden", "工作区路径不被允许")
        except PathMissing:
            raise BridgeError(404, "workspace_path_missing", "工作区目录不存在")

    def list_workspaces(self) -> list[dict]:
        items = []
        for ws in self.workspace_list:
            entry: dict[str, Any] = {"id": ws["id"], "name": ws["name"], "default_agent": ws["default_agent"]}
            try:
                real = resolve_workspace_dir(ws["path"])
            except (PathForbidden, PathMissing):
                entry.update(status="unavailable", branch=None, dirty_count=None)
            else:
                entry.update(status="ok", **workspace_info(real))
            items.append(entry)
        return items

    def diff(self, workspace_id: str) -> dict:
        ws = self.workspace(workspace_id)
        real = self._resolve(ws)
        return {"workspace_id": ws["id"], **workspace_diff(real)}

    def create_run(self, body: dict) -> dict:
        workspace_id = body.get("workspace_id")
        prompt = body.get("prompt")
        session_id = body.get("session_id")
        agent = body.get("agent")
        if not isinstance(workspace_id, str) or not WORKSPACE_ID_RE.match(workspace_id):
            raise BridgeError(400, "invalid_request", "workspace_id 非法")
        if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > MAX_PROMPT or "\x00" in prompt:
            raise BridgeError(400, "invalid_request", f"prompt 必须为 1-{MAX_PROMPT} 字符的非空文本")
        if session_id is not None and (not isinstance(session_id, str) or not SESSION_ID_RE.match(session_id)):
            raise BridgeError(400, "invalid_session_id", "session_id 格式非法")
        if agent is not None and not isinstance(agent, str):
            raise BridgeError(400, "invalid_request", "agent 必须为字符串")
        ws = self.workspace(workspace_id)
        real = self._resolve(ws)
        agent_name = agent or ws["default_agent"]
        try:
            adapter = get_adapter(agent_name, self.adapter_factories)
        except UnknownAgent:
            raise BridgeError(400, "unknown_agent", "未知的 agent 类型")
        except AgentNotImplemented:
            raise BridgeError(501, "not_implemented_yet", "该 agent 尚未实现")
        if not adapter.is_available():
            raise BridgeError(503, "agent_unavailable", "agent CLI 不可用")
        return self.runs.start_run(ws["id"], real, prompt, session_id, agent_name, adapter)

    def approve(self, run_id: str, body: dict) -> None:
        approval_id = body.get("approval_id")
        decision = body.get("decision")
        if not isinstance(approval_id, str) or not 1 <= len(approval_id) <= MAX_APPROVAL_ID:
            raise BridgeError(400, "invalid_request", "approval_id 非法")
        if decision not in ("approve", "reject"):
            raise BridgeError(400, "invalid_request", "decision 必须为 approve 或 reject")
        self.runs.submit_approval(run_id, approval_id, decision)

    def cc_switch_summary(self, days: int) -> dict:
        return build_summary(self.cc_switch_db_path, days)

    def cc_switch_logs(self, limit: int, app_type: str | None = None) -> dict:
        return build_logs(self.cc_switch_db_path, limit, app_type)


def _int_param(query: dict[str, list[str]], key: str, default: int) -> int:
    values = query.get(key)
    if not values:
        return default
    try:
        return int(str(values[0]).strip(), 10)
    except (TypeError, ValueError):
        return default


def _app_type_param(query: dict[str, list[str]]) -> str | None:
    values = query.get("app_type")
    if not values:
        return None
    raw = (values[0] or "").strip()
    if not raw:
        return None
    if not APP_TYPE_RE.match(raw):
        raise BridgeError(400, "invalid_request", "app_type 非法（仅允许字母、数字、_ 与 -，最长 32）")
    return raw


class BridgeHandler(BaseHTTPRequestHandler):
    server_version = f"PCBridge/{VERSION}"
    sys_version = ""

    def log_message(self, format: str, *args: Any) -> None:
        return

    @property
    def app(self) -> BridgeApp:
        return self.server.app  # type: ignore[attr-defined]

    def do_GET(self) -> None:
        self._dispatch("GET")

    def do_POST(self) -> None:
        self._dispatch("POST")

    def _dispatch(self, method: str) -> None:
        try:
            status, payload = self._route(method)
        except BridgeError as exc:
            status, payload = exc.status, _error(exc.code, exc.message)
        except Exception:
            status, payload = 500, _error("internal_error", "内部错误")
        self._send(status, payload)

    def _route(self, method: str) -> tuple[int, dict]:
        path = urlsplit(self.path).path.rstrip("/") or "/"
        if path == "/health":
            if method != "GET":
                raise BridgeError(405, "method_not_allowed", "方法不允许")
            return 200, {"status": "ok", "version": VERSION}
        if not path.startswith(API_PREFIX):
            raise BridgeError(404, "not_found", "路径不存在")
        self._authorize()
        parts = [unquote(part) for part in path[len(API_PREFIX):].split("/")]
        if parts == ["workspaces"] and method == "GET":
            return 200, {"workspaces": self.app.list_workspaces()}
        if len(parts) == 3 and parts[0] == "workspaces" and parts[2] == "diff" and method == "GET":
            return 200, self.app.diff(parts[1])
        if parts == ["runs"]:
            if method == "GET":
                return 200, {"runs": self.app.runs.list_recent()}
            if method == "POST":
                return 202, self.app.create_run(self._read_json())
        if len(parts) == 2 and parts[0] == "runs" and method == "GET":
            return 200, self.app.runs.get(parts[1])
        if len(parts) == 3 and parts[0] == "runs" and method == "POST":
            if parts[2] == "approve":
                self.app.approve(parts[1], self._read_json())
                return 200, self.app.runs.get(parts[1])
            if parts[2] == "cancel":
                return 202, self.app.runs.request_cancel(parts[1])
        if (len(parts) == 3 and parts[0] == "usage" and parts[1] == "cc-switch"
                and parts[2] in ("summary", "logs")):
            if method != "GET":
                raise BridgeError(405, "method_not_allowed", "方法不允许")
            query = parse_qs(urlsplit(self.path).query, keep_blank_values=True)
            if parts[2] == "summary":
                return 200, self.app.cc_switch_summary(_int_param(query, "days", DEFAULT_DAYS))
            return 200, self.app.cc_switch_logs(
                _int_param(query, "limit", DEFAULT_LIMIT), _app_type_param(query))
        raise BridgeError(404, "not_found", "路径不存在")

    def _authorize(self) -> None:
        if not token_matches(self.headers.get("Authorization"), self.app.token):
            raise BridgeError(401, "unauthorized", "缺少或错误的令牌")

    def _read_json(self) -> dict:
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            raise BridgeError(400, "invalid_request", "Content-Length 非法")
        if length < 0 or length > MAX_BODY:
            raise BridgeError(413, "payload_too_large", "请求体过大")
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            raise BridgeError(400, "invalid_json", "请求体不是合法 JSON")
        if not isinstance(data, dict):
            raise BridgeError(400, "invalid_request", "请求体必须为 JSON 对象")
        return data

    def _send(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)


class BridgeHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    # SO_REUSEADDR on Windows lets another process take over a bound port, so it is disabled there.
    allow_reuse_address = os.name != "nt"
    app: BridgeApp


def create_server(app: BridgeApp, host: str, port: int) -> BridgeHTTPServer:
    server = BridgeHTTPServer((host, port), BridgeHandler)
    server.app = app
    return server
