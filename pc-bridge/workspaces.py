"""Read-only git information for whitelisted workspaces. Every call is shell=False with a timeout."""

from __future__ import annotations

import subprocess

GIT_TIMEOUT = 15
DIFF_LIMIT = 8000


def _git(directory: str, args: list[str]) -> str | None:
    try:
        proc = subprocess.run(
            ["git", *args],
            cwd=directory,
            shell=False,
            capture_output=True,
            timeout=GIT_TIMEOUT,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    if proc.returncode != 0:
        return None
    return proc.stdout.decode("utf-8", errors="replace")


def workspace_info(directory: str) -> dict:
    branch = None
    branch_out = _git(directory, ["rev-parse", "--abbrev-ref", "HEAD"])
    if branch_out is not None and branch_out.strip():
        branch = branch_out.strip()
    status_out = _git(directory, ["--no-optional-locks", "status", "--porcelain"])
    dirty_count = None
    if status_out is not None:
        dirty_count = sum(1 for line in status_out.splitlines() if line.strip())
    return {"branch": branch, "dirty_count": dirty_count}


def workspace_diff(directory: str) -> dict:
    out = _git(directory, ["--no-pager", "diff", "--stat", "--no-color"])
    if out is None:
        return {"diff_stat": None, "truncated": False}
    text, truncated = clip_diff(out)
    return {"diff_stat": text, "truncated": truncated}


def clip_diff(text: str, limit: int = DIFF_LIMIT) -> tuple[str, bool]:
    if len(text) <= limit:
        return text, False
    return text[:limit], True
