"""RK-01 fix: gate decision core that does NOT depend on tests/conftest.py.

Why this exists
---------------
The P0-03A gate, the AST two-tier scan, A-2 environment isolation, A-3 config
guard and A-4 path whitelist all live inside ``tests/conftest.py``.
``pytest --noconftest`` makes pytest skip that file entirely, so the whole
defence line silently vanished (measured: EXIT=0, GATE_LINES=0,
382 tests collected). No amount of code inside conftest can defend against an
option that prevents conftest from being imported.

The fix splits the DECISION into this standalone module and loads the HOOKS
through an independently registered pytest plugin (``p0_gate_plugin.py`` via
``-p`` in pytest.ini). ``--noconftest`` does not affect ``-p`` plugins.

The numeric floors are the SAME ones enforced by conftest (27 safety cases /
40 remediation cases). This module does not relax, delete, or recount any test.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable, Sequence, Tuple

SAFETY_CASE_COUNT = 27
REMEDIATION_CASE_COUNT = 40

SAFETY_MARKER = "test_startup_safety.py"
REMEDIATION_MARKER = "test_p0_remediation_"


@dataclass(frozen=True)
class P0GateDecision:
    forced: bool
    collected_safety: int
    collected_remediation: int
    collected_total: int
    filters: Tuple[str, ...]
    collect_only: bool
    ok: bool
    reason: str

    def render(self) -> str:
        return (
            f"forced={self.forced} "
            f"safety={self.collected_safety}/{SAFETY_CASE_COUNT} "
            f"remediation={self.collected_remediation}/{REMEDIATION_CASE_COUNT} "
            f"total={self.collected_total} "
            f"filters={','.join(self.filters) if self.filters else 'none'} "
            f"collect_only={self.collect_only} "
            f"ok={self.ok}"
        )


def normalise(nodeid: str) -> str:
    return nodeid.replace("\\", "/")


def p0_gate_decide(
    nodeids: Iterable[str],
    *,
    collect_only: bool = False,
    filters: Sequence[str] = (),
) -> P0GateDecision:
    """Pure, fail-closed decision. No I/O, no pytest dependency."""
    ids = [normalise(n) for n in nodeids]
    safety = sum(1 for n in ids if SAFETY_MARKER in n)
    remediation = sum(1 for n in ids if REMEDIATION_MARKER in n)
    filt = tuple(sorted(set(str(f) for f in filters if f)))
    problems = []
    if safety < SAFETY_CASE_COUNT:
        problems.append(
            f"安全专项用例不足：收集 {safety}，下限 {SAFETY_CASE_COUNT}"
        )
    if remediation < REMEDIATION_CASE_COUNT:
        problems.append(
            f"整改专项用例不足：{remediation}/{REMEDIATION_CASE_COUNT}"
        )
    return P0GateDecision(
        forced=True,  # no opt-out: any conditional force is bypassable
        collected_safety=safety,
        collected_remediation=remediation,
        collected_total=len(ids),
        filters=filt,
        collect_only=bool(collect_only),
        ok=not problems,
        reason="; ".join(problems) if problems else "complete safety suite collected",
    )
