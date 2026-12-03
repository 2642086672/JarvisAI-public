"""RK-01 fix: independently loaded pytest plugin enforcing the P0-03A gate.

This module is the single source of truth for the hook implementations. It is
exposed to pytest through an INSTALLED pytest11 entry point
(``jme-p0-gate`` -> ``jme_p0_gate.plugin`` in ``jme/p0_gate_dist``), not via
conftest and not via ``-p`` in addopts. Entry-point plugins load regardless of
``--noconftest``, ``PYTEST_ADDOPTS`` or ``-o addopts=``; pytest.ini also sets
``required_plugins = jme-p0-gate`` so a missing installation fails at startup.

Scope boundary (stated honestly): this plugin enforces the collection floor
(27 safety + 40 remediation cases), the execution-time reconciliation and the
refusal to run with an incomplete suite. The AST two-tier scan / A-2 / A-3 / A-4
remain conftest-only; when ``--noconftest`` is deliberately passed those
conftest-level defences are still absent, but the gate itself is present and any
attempt to reduce the safety suite is detected. The unified wrapper
(``scripts/run_tests.py``) rejects ``--noconftest`` outright.
"""
from __future__ import annotations

from typing import Any, Dict, List

import pytest

from p0_gate_core import p0_gate_decide

_GATE_PREFIX = "[P0-03A GATE(plugin)]"

# Module-level state: one pytest process == one session. This avoids depending
# on conftest or on attaching attributes to Report objects.
_STATE: Dict[str, Any] = {}


def _reset_state() -> None:
    _STATE.clear()
    _STATE.update(
        {
            "collected": 0,
            "executed": 0,
            "passed": 0,
            "failed": 0,
            "skipped": 0,
            "collect_only": False,
        }
    )


def _filters(config) -> List[str]:
    option = config.option
    found: List[str] = []
    checks = (
        ("keyword", "-k"),
        ("markexpr", "-m"),
        ("deselect", "--deselect"),
        ("ignore", "--ignore"),
        ("confcutdir", "--confcutdir"),
        ("noconftest", "--noconftest"),
    )
    for attr, label in checks:
        if getattr(option, attr, None):
            found.append(label)
    return found


def pytest_configure(config) -> None:
    _reset_state()


@pytest.hookimpl(trylast=True)
def pytest_collection_modifyitems(session, config, items) -> None:
    # trylast is REQUIRED: pytest's built-in -k / --deselect filtering also runs
    # in this hook. Without it the plugin sees the full 403 items before any
    # deselection and cannot detect a reduced safety suite.
    collect_only = bool(getattr(config.option, "collectonly", False))
    decision = p0_gate_decide(
        [item.nodeid for item in items],
        collect_only=collect_only,
        filters=_filters(config),
    )
    print(f"{_GATE_PREFIX} {decision.render()}")
    _STATE["collected"] = decision.collected_total
    _STATE["collect_only"] = collect_only
    if not decision.ok:
        print(f"{_GATE_PREFIX} FAIL {decision.reason}")
        pytest.exit(f"{_GATE_PREFIX} FAIL {decision.reason}", returncode=2)


def pytest_runtest_logreport(report) -> None:
    if not _STATE:
        return
    if report.when == "setup" and report.skipped:
        _STATE["skipped"] += 1
        return
    if report.when != "call":
        return
    _STATE["executed"] += 1
    if report.passed:
        _STATE["passed"] += 1
    elif report.failed:
        _STATE["failed"] += 1
    elif report.skipped:
        _STATE["skipped"] += 1


def pytest_sessionfinish(session, exitstatus) -> None:
    if not _STATE:
        return
    collect_only = bool(_STATE.get("collect_only"))
    collected = int(_STATE.get("collected", 0))
    executed = int(_STATE.get("executed", 0))
    skipped = int(_STATE.get("skipped", 0))
    print(
        f"{_GATE_PREFIX} RESULT collected={collected} executed={executed} "
        f"passed={_STATE.get('passed', 0)} failed={_STATE.get('failed', 0)} "
        f"skipped={skipped} collect_only={collect_only}"
    )
    if collect_only:
        return
    # A full-suite run must actually execute every collected test, with no skips.
    if executed < collected or skipped:
        print(f"{_GATE_PREFIX} FAIL execution reconciliation")
        session.exitstatus = 2
