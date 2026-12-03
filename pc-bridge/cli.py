"""Command-line parsing and startup wiring. Kept separate from __main__.py so tests can import it."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from audit import AuditLog
from config import (
    ALL_INTERFACES,
    DEFAULT_HOST,
    DEFAULT_PORT,
    ConfigError,
    bridge_home,
    ensure_home,
    load_or_create_token,
    load_workspaces,
)
from server import VERSION, BridgeApp, create_server


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="pc-bridge", description="PC-BRIDGE-01 backend")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="监听端口（默认 8788）")
    parser.add_argument(
        "--allow-lan",
        action="store_true",
        help="监听 0.0.0.0（局域网可达）。默认仅监听 127.0.0.1。切勿暴露到公网。",
    )
    parser.add_argument("--home", default=None, help="配置目录（默认 JARVIS_BRIDGE_HOME 或 ~/.jarvis-bridge）")
    return parser.parse_args(argv)


def host_for(args: argparse.Namespace) -> str:
    return ALL_INTERFACES if args.allow_lan else DEFAULT_HOST


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    if not 1 <= args.port <= 65535:
        print("端口必须在 1-65535 之间", file=sys.stderr)
        return 2
    home: Path = bridge_home(args.home)
    try:
        ensure_home(home)
        workspaces = load_workspaces(home)
    except (ConfigError, OSError) as exc:
        print(f"配置错误: {exc}", file=sys.stderr)
        return 2
    token = load_or_create_token(home)
    app = BridgeApp(workspaces, token, AuditLog(home / "audit.jsonl"))
    host = host_for(args)
    server = create_server(app, host, args.port)
    print(f"PC-BRIDGE-01 {VERSION} 监听 http://{host}:{args.port}")
    print(f"令牌文件: {home / 'token'}（内容不会输出，请自行读取）")
    if args.allow_lan:
        print("警告: 已开启局域网监听 (0.0.0.0)。请确认仅在可信网络中使用，严禁暴露公网。")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0
