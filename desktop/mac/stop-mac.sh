#!/usr/bin/env bash
# Jarvis Desktop V1 — stop the background daemon cleanly.
#
#   ./stop-mac.sh            # SIGTERM → 等待 → SIGKILL
#   ./stop-mac.sh --port 17890
set -euo pipefail

JARVIS_HOME="${JARVIS_DESKTOP_HOME:-${HOME}/.jarvis-desktop}"
PID_FILE="${JARVIS_HOME}/daemon.pid"

say() { printf '\033[1;34m[jarvis]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[jarvis]\033[0m %s\n' "$*" >&2; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --port) JARVIS_DESKTOP_PORT="${2:?}"; shift 2 ;;
    --help|-h) sed -n '2,6p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "未知参数: $1" >&2; exit 2 ;;
  esac
done

if [[ ! -f "${PID_FILE}" ]]; then
  warn "没有找到 ${PID_FILE}，守护进程可能未在运行。"
  exit 0
fi

PID="$(cat "${PID_FILE}" 2>/dev/null || true)"
if [[ -z "${PID}" ]] || ! kill -0 "${PID}" 2>/dev/null; then
  warn "pid ${PID:-<空>} 已不存在，清理 pid 文件。"
  rm -f "${PID_FILE}"
  exit 0
fi

say "停止守护进程 pid ${PID} …"
kill -TERM "${PID}" 2>/dev/null || true
for _ in $(seq 1 40); do
  if ! kill -0 "${PID}" 2>/dev/null; then
    rm -f "${PID_FILE}"
    say "已停止。"
    exit 0
  fi
  sleep 0.25
done

warn "10 秒内未退出，发送 SIGKILL。"
kill -KILL "${PID}" 2>/dev/null || true
rm -f "${PID_FILE}"
say "已强制停止。"
