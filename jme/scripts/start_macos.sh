#!/usr/bin/env bash
# Start JME on macOS.
#
#   ./scripts/start_macos.sh              # bind 127.0.0.1 only
#   ./scripts/start_macos.sh --lan        # bind 0.0.0.0 for iPhone / Expo Go
#   ./scripts/start_macos.sh --lan-test   # --lan + expose the /api-test page
#
# The script never creates or migrates the database. It expects the existing
# jme/data/jme.db (see DEVELOPMENT-HANDOFF A-01).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

LAN=0
LAN_TEST=0
for arg in "$@"; do
  case "$arg" in
    --lan)
      LAN=1
      ;;
    --lan-test)
      LAN=1
      LAN_TEST=1
      ;;
    -h|--help)
      sed -n '2,9p' "$0"
      exit 0
      ;;
    *)
      echo "[JME] Unknown argument: $arg" >&2
      echo "[JME] Usage: $0 [--lan|--lan-test]" >&2
      exit 2
      ;;
  esac
done

PY="$ROOT/.venv/bin/python"
if [[ ! -x "$PY" ]]; then
  echo "[JME] Missing $PY" >&2
  echo "[JME] Create the environment with:" >&2
  echo "      python3.13 -m venv .venv" >&2
  echo "      .venv/bin/pip install -r requirements.txt" >&2
  echo "      .venv/bin/pip install -e p0_gate_dist" >&2
  exit 1
fi

PORT="${JME_PORT:-8777}"
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "[JME] Port $PORT is already in use. Run scripts/stop_macos.sh first." >&2
  exit 1
fi

export JME_DATA_DIR="${JME_DATA_DIR:-./data}"
export JME_LOG_LEVEL="${JME_LOG_LEVEL:-INFO}"
if [[ "$LAN" == "1" ]]; then
  export JME_ALLOW_REMOTE=1
  export JME_HOST="${JME_HOST:-0.0.0.0}"
fi
if [[ "$LAN_TEST" == "1" ]]; then
  export JME_LAN_TEST=1
fi

mkdir -p "$ROOT/data"
LOG="$ROOT/data/jme-server-macos.log"
PIDFILE="$ROOT/data/jme-server-macos.pid"

nohup "$PY" -m app.main >"$LOG" 2>&1 &
PID=$!
echo "$PID" >"$PIDFILE"

for _ in $(seq 1 30); do
  if curl -fsS --max-time 1 "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then
    echo "[JME] Started (pid $PID) on http://127.0.0.1:$PORT"
    if [[ "$LAN" == "1" ]]; then
      IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
      if [[ -n "$IP" ]]; then
        echo "[JME] LAN base URL: http://$IP:$PORT"
      else
        echo "[JME] LAN mode enabled, but no Wi-Fi/Ethernet IPv4 address was found."
      fi
    fi
    if [[ "$LAN_TEST" == "1" ]]; then
      echo "[JME] LAN TEST mode: $ROOT/api-test page is exposed. Use only for supervised device tests."
    fi
    echo "[JME] API token file: $ROOT/data/.jme_token"
    echo "[JME] Log: $LOG"
    exit 0
  fi
  if ! kill -0 "$PID" 2>/dev/null; then
    echo "[JME] Server exited during startup. Last log lines:" >&2
    tail -20 "$LOG" >&2 || true
    rm -f "$PIDFILE"
    exit 1
  fi
  sleep 0.5
done

echo "[JME] Server did not become healthy in 15s. Last log lines:" >&2
tail -20 "$LOG" >&2 || true
exit 1
