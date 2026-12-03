#!/usr/bin/env bash
# Create a consistent SQLite backup of the JME database on macOS.
#
#   ./scripts/backup_macos.sh
#   ./scripts/backup_macos.sh -o /tmp/jme-backup.db
#
# All arguments are forwarded to scripts/backup_db.py.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PY="$ROOT/.venv/bin/python"
if [[ ! -x "$PY" ]]; then
  echo "[JME] Missing $PY; create the virtual environment first." >&2
  exit 1
fi

cd "$ROOT"
exec "$PY" "$ROOT/scripts/backup_db.py" "$@"
