#!/usr/bin/env python3
"""Unified test entry point for JarvisAI JME (RK-01 fix, second layer).

Why a wrapper is still needed
-----------------------------
``pytest.ini`` now loads the gate as an independent plugin and
``required_plugins`` blocks most attempts to drop it, but a human can still
deliberately pass ``--noconftest`` (conftest-level AST/ENV/path defences stay
absent) or ``--confcutdir``. The wrapper is the documented, CI-fixed entry point:
it rejects those options, keeps the plugin explicitly loaded even when addopts
is overridden, and uses an external basetemp so pytest's tmp-directory GC does
not trip the environment's safe-delete guard.

It does NOT delete tests, relax assertions, or change any test count.

Usage:  python scripts/run_tests.py [--collect-only] [extra pytest args...]
Exit:   the real pytest exit code, or 2 for a rejected invocation.
"""
from __future__ import annotations

import os
import subprocess
import sys
import tempfile
from pathlib import Path

FORBIDDEN_EXACT = {"--noconftest", "--confcutdir"}
FORBIDDEN_PREFIXES = ("-o", "-oaddopts", "--override-ini")


def _find_forbidden_override(argv):
    """Detect both '-o addopts=...' (two args) and '-oaddopts=...' (one arg)."""
    for index, arg in enumerate(argv):
        low = arg.lower()
        if arg in ("-o", "--override-ini"):
            nxt = argv[index + 1] if index + 1 < len(argv) else ""
            if nxt.lower().startswith("addopts"):
                return f"{arg} {nxt}"
        elif low.startswith("-o") and "addopts" in low:
            return arg
        elif low.startswith("--override-ini=") and "addopts" in low:
            return arg
    return None


def main(argv) -> int:
    override = _find_forbidden_override(argv)
    if override:
        print(f"[run_tests] REJECTED: {override} would override pytest.ini addopts")
        return 2
    for arg in argv:
        if arg in FORBIDDEN_EXACT:
            print(f"[run_tests] REJECTED: {arg} disables the safety gate or confcutdir boundary")
            return 2
        if arg.startswith("--confcutdir"):
            print(f"[run_tests] REJECTED: {arg} narrows conftest loading")
            return 2

    # A FRESH basetemp per run. pytest calls rm_rf() on an existing basetemp,
    # and deleting a previous run's thousands of tmp files trips the host's
    # bulk-delete guard (observed: SystemExit(1) -> pytest EXIT=3).
    import os as _os
    import time as _time

    basetemp = (
        Path(tempfile.gettempdir())
        / f"jarvisai-pytest-{_os.getpid()}-{int(_time.time())}"
    )
    # The gate is loaded by the installed pytest11 entry point, so no -p or
    # PYTEST_PLUGINS injection is needed here. Not passing -q twice keeps the
    # "N passed" summary visible; pytest.ini supplies the single -q.
    cmd = [
        sys.executable,
        "-m",
        "pytest",
        f"--basetemp={basetemp.as_posix()}",
        *argv,
    ]
    print("[run_tests] " + " ".join(cmd))
    completed = subprocess.run(cmd, cwd=str(Path(__file__).resolve().parents[1]))
    return int(completed.returncode)


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
