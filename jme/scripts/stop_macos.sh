#!/usr/bin/env bash
# Stop the JME service started by start_macos.sh.
#
#   ./scripts/stop_macos.sh
#   JME_PORT=8778 ./scripts/stop_macos.sh
#
# Only processes whose command line contains "app.main" are killed.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${JME_PORT:-8777}"
PIDFILE="$ROOT/data/jme-server-macos.pid"

is_jme() {
  local pid="$1"
  local cmd
  cmd="$(ps -p "$pid" -o command= 2>/dev/null || true)"
  case "$cmd" in
    *"app.main"*) return 0 ;;
    *) return 1 ;;
  esac
}

stop_pid() {
  local pid="$1"
  if ! is_jme "$pid"; then
    echo "[JME] PID $pid is not a JME app.main process; refusing to kill it."
    return 1
  fi
  kill "$pid"
  for _ in $(seq 1 25); do
    if ! kill -0 "$pid" 2>/dev/null; then
      echo "[JME] Stopped pid $pid."
      return 0
    fi
    sleep 0.2
  done
  echo "[JME] PID $pid did not exit after 5s; sending SIGKILL."
  kill -9 "$pid" 2>/dev/null || true
  echo "[JME] Killed pid $pid."
}

FOUND=0
if [[ -f "$PIDFILE" ]]; then
  PID="$(cat "$PIDFILE")"
  if [[ -n "$PID" ]] && kill -0 "$PID" 2>/dev/null; then
    stop_pid "$PID" && FOUND=1
  fi
  rm -f "$PIDFILE"
fi

# Fallback for a process started outside the script.
for PID in $(lsof -ti "tcp:$PORT" -sTCP:LISTEN 2>/dev/null || true); do
  if is_jme "$PID"; then
    stop_pid "$PID" && FOUND=1
  fi
done

if [[ "$FOUND" == "0" ]]; then
  echo "[JME] No JME listener found on port $PORT."
fi
