#!/usr/bin/env bash
# Export JME memories to JSON on macOS.
#
#   ./scripts/export_macos.sh
#   ./scripts/export_macos.sh -o /tmp/jme.json -memory-type PROJECT -status ACTIVE
#
# All arguments are forwarded to scripts/export_memories.py.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PY="$ROOT/.venv/bin/python"
if [[ ! -x "$PY" ]]; then
  echo "[JME] Missing $PY; create the virtual environment first." >&2
  exit 1
fi

cd "$ROOT"
exec "$PY" "$ROOT/scripts/export_memories.py" "$@"
