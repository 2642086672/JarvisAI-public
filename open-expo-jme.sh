#!/usr/bin/env bash
# Open the Expo dev server and the JME LAN test service for JarvisAI (macOS).
#
#   ./open-expo-jme.sh                 # Expo (LAN, 8081) + JME LAN test (0.0.0.0:8777)
#   ./open-expo-jme.sh --skip-jme      # Expo only
#   ./open-expo-jme.sh --skip-expo     # JME only
#
# macOS counterpart of open-expo-jme.ps1:
# - Expo runs in its own Terminal window: npx expo start --lan (port 8081).
# - JME runs through jme/scripts/start_macos.sh --lan-test (LAN mode 0.0.0.0:8777
#   plus the /api-test token page). No elevation is needed on macOS; the
#   application firewall may ask once to allow incoming connections for Python.
# - A service that is already listening on its port is left alone.
# - The Windows -Subnet firewall scoping has no macOS equivalent and is omitted.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
JME_SCRIPT="$ROOT/jme/scripts/start_macos.sh"
EXPO_PORT=8081
JME_PORT="${JME_PORT:-8777}"

SKIP_EXPO=0
SKIP_JME=0
for arg in "$@"; do
  case "$arg" in
    --skip-expo) SKIP_EXPO=1 ;;
    --skip-jme) SKIP_JME=1 ;;
    -h|--help)
      sed -n '2,14p' "$0"
      exit 0
      ;;
    *)
      echo "[open-expo-jme] Unknown argument: $arg" >&2
      echo "[open-expo-jme] Usage: $0 [--skip-expo] [--skip-jme]" >&2
      exit 2
      ;;
  esac
done

listening() {
  lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
}

if [[ "$SKIP_EXPO" == "0" ]]; then
  if listening "$EXPO_PORT"; then
    echo "[expo] port $EXPO_PORT is already listening, not starting another Expo server."
  else
    echo "[expo] starting Expo dev server (LAN) in a new Terminal window..."
    printf -v EXPO_CMD 'cd %q && npx expo start --lan' "$ROOT"
    if ! osascript \
      -e 'on run argv' \
      -e 'tell application "Terminal" to do script (item 1 of argv)' \
      -e 'end run' \
      "$EXPO_CMD" >/dev/null 2>&1; then
      # Headless fallback (no Terminal access): background with a log file.
      EXPO_LOG="${TMPDIR:-/tmp}/jarvisai-expo.log"
      echo "[expo] could not open a Terminal window; running in background, log: $EXPO_LOG"
      (cd "$ROOT" && nohup npx expo start --lan >"$EXPO_LOG" 2>&1 &)
    fi
  fi
fi

if [[ "$SKIP_JME" == "0" ]]; then
  if listening "$JME_PORT"; then
    echo "[jme] port $JME_PORT is already listening, not starting JME again."
  elif [[ ! -x "$JME_SCRIPT" ]]; then
    echo "[jme][ERROR] missing $JME_SCRIPT" >&2
    exit 1
  else
    echo "[jme] starting JME in LAN test mode (0.0.0.0:$JME_PORT, /api-test exposed)..."
    "$JME_SCRIPT" --lan-test
  fi
fi

echo ""
echo "Done. Expo output is in its own window; JME logs to jme/data/jme-server-macos.log."
echo "JME LAN URL and token page: http://<lan-ip>:$JME_PORT/api-test (see the JME startup output)."
echo "Stop JME later with jme/scripts/stop_macos.sh; stop Expo with Ctrl+C in its window."
