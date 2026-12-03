"""pytest11 entry point: re-export the hook implementations.

Kept as a thin wrapper so there is exactly ONE copy of the gate logic
(``jme/p0_gate_plugin.py`` + ``jme/p0_gate_core.py``). The JME root is added to
sys.path before importing, because the distribution lives in a subdirectory.
"""
from __future__ import annotations

import sys
from pathlib import Path

_JME_ROOT = Path(__file__).resolve().parents[2]
if str(_JME_ROOT) not in sys.path:
    sys.path.insert(0, str(_JME_ROOT))

# pluggy discovers pytest_* callables at module level; import * brings all of
# them in from the single source of truth.
from p0_gate_plugin import (  # noqa: F401,E402
    pytest_collection_modifyitems,
    pytest_configure,
    pytest_runtest_logreport,
    pytest_sessionfinish,
)
