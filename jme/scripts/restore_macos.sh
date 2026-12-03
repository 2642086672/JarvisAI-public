#!/usr/bin/env bash
# Verify and restore a JME database backup on macOS.
#
#   ./scripts/restore_macos.sh backups/jme-20261110-190000.db --dry-run
#   ./scripts/restore_macos.sh backups/jme-20261110-190000.db --force
#
# Stop JME first: restore is an offline operation.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PY="$ROOT/.venv/bin/python"
if [[ ! -x "$PY" ]]; then
  echo "[JME] Missing $PY; create the virtual environment first." >&2
  exit 1
fi

cd "$ROOT"
exec "$PY" "$ROOT/scripts/restore_db.py" "$@"
