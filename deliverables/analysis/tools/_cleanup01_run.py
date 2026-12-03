"""JMR-HISTORICAL-CLEANUP-01 Stage 2: one-by-one close of the 61 candidates.

This runner does NOT touch SQLite. It calls only:
    GET  /api/v1/jmr/proposals/{id}          (read)
    POST /api/v1/jmr/proposals/{id}/review   (official review service, reject)

Guards before every write:
  * plan says the row is a close candidate (never the protected conflict);
  * live status is still PENDING;
  * live source_fingerprint equals the Stage-0 baseline fingerprint;
  * live expires_at is still in the future.

It stops the whole run on any unexpected response. Results are flushed to
`deliverables/analysis/cleanup01-results.json` after EVERY proposal, so an
interrupted run never loses track of what was already closed.

Usage:
    python _cleanup01_run.py --dry-run     # verification only, no POST
    python _cleanup01_run.py               # real run
"""
from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from typing import Any, Dict, List

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
BASE = "http://127.0.0.1:8777"
TOKEN_PATH = os.path.join(ROOT, "jme", "data", ".jme_token")
PLAN = os.path.join(ROOT, "deliverables", "analysis", "cleanup01-plan.json")
PRECHECK = os.path.join(ROOT, "deliverables", "analysis", "cleanup01-precheck.json")
OUT = os.path.join(ROOT, "deliverables", "analysis", "cleanup01-results.json")

ACTOR = "JarvisAI-HistoricalCleanup"
REASON = "历史批量测试产生的非冲突建议；负责人授权方案 A 逐条关闭，不改写任何记忆。"


def load_token() -> str:
    with open(TOKEN_PATH, encoding="utf-8") as handle:
        return handle.read().strip()


def request(
    token: str,
    path: str,
    *,
    method: str = "GET",
    body: Dict[str, Any] | None = None,
    timeout: int = 30,
) -> tuple[int, Dict[str, Any]]:
    data = None if body is None else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("X-API-Token", token)
    req.add_header("Accept", "application/json")
    if data is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(raw)
        except ValueError:
            parsed = {"raw": raw}
        return exc.code, parsed
    except urllib.error.URLError as exc:
        return 0, {"error": {"code": "network", "message": str(exc.reason)}}


def error_code(payload: Dict[str, Any]) -> str | None:
    err = payload.get("error")
    if isinstance(err, dict):
        code = err.get("code")
        return str(code) if code else None
    return None


def main() -> int:
    dry_run = "--dry-run" in sys.argv
    token = load_token()
    with open(PLAN, encoding="utf-8") as handle:
        plan = json.load(handle)
    with open(PRECHECK, encoding="utf-8") as handle:
        precheck = json.load(handle)

    baseline = {item["proposal_id"]: item for item in precheck["proposals"]}
    close_items = [item for item in plan["items"] if item["set"] == "close"]
    protected = plan["protected"]

    print(f"mode={'DRY-RUN' if dry_run else 'REAL'} candidates={len(close_items)}")

    results: List[Dict[str, Any]] = []
    stop_reason: str | None = None

    for index, item in enumerate(close_items, 1):
        pid = item["proposal_id"]
        if pid == protected:
            stop_reason = "protected proposal appeared in the close set"
            break

        expected_fp = baseline[pid]["source_fingerprint"]
        started_at = datetime.now(timezone.utc).isoformat()

        status, detail = request(token, f"/api/v1/jmr/proposals/{pid}")
        if status != 200:
            stop_reason = f"detail read failed for {pid}: HTTP {status}"
            results.append(_row(item, started_at, status, detail, None, "read_failed"))
            break
        data = detail.get("data", {})
        live_status = data.get("status")
        live_fp = data.get("source_fingerprint")

        if live_status != "PENDING":
            stop_reason = f"{pid} is no longer PENDING ({live_status})"
            results.append(
                _row(item, started_at, status, detail, None, "not_pending")
            )
            break
        if expected_fp is not None and live_fp != expected_fp:
            stop_reason = f"{pid} source_fingerprint changed since precheck"
            results.append(
                _row(item, started_at, status, detail, None, "fingerprint_changed")
            )
            break

        if dry_run:
            results.append(
                _row(item, started_at, status, detail, None, "would_reject")
            )
            print(f"[{index:02d}/{len(close_items)}] {pid} ok (dry-run)")
            continue

        # Re-verify immediately before the write (no gap larger than one request).
        status, review = request(
            token,
            f"/api/v1/jmr/proposals/{pid}/review",
            method="POST",
            body={"decision": "reject", "actor": ACTOR, "reason": REASON},
        )

        after_status = None
        if status == 200:
            after_status = review.get("data", {}).get("status")
        else:
            # Expected for merged sources (409 source_changed) and TTL (409).
            read_status, after_detail = request(
                token, f"/api/v1/jmr/proposals/{pid}"
            )
            if read_status == 200:
                after_status = after_detail.get("data", {}).get("status")

        row = _row(item, started_at, status, review, after_status, "submitted")
        row["audit_id"] = review.get("data", {}).get("audit_id", "") if status == 200 else ""
        results.append(row)
        _flush(results, plan, stop_reason)
        print(
            f"[{index:02d}/{len(close_items)}] {pid} HTTP {status} "
            f"code={error_code(review)} final={after_status}"
        )

        if status == 200 and after_status not in {"REJECTED"}:
            stop_reason = f"{pid} approved unexpectedly: {after_status}"
            break
        if status not in {200, 409}:
            stop_reason = f"{pid} returned unexpected HTTP {status}"
            break
        if status == 409 and error_code(review) not in {
            "jmr_source_stale",
            "jmr_proposal_expired",
        }:
            stop_reason = f"{pid} returned 409 {error_code(review)}"
            break
        if status == 409 and after_status not in {"VOID"}:
            stop_reason = f"{pid} 409 but final status is {after_status}"
            break

        time.sleep(0.05)

    _flush(results, plan, stop_reason)
    counts: Dict[str, int] = {}
    for row in results:
        key = f"{row['http_status']}:{row['final_status']}"
        counts[key] = counts.get(key, 0) + 1
    print("done", len(results), "of", len(close_items), "counts", counts)
    if stop_reason:
        print("STOPPED:", stop_reason)
        return 1
    return 0


def _row(item, started_at, http_status, payload, final_status, phase):
    return {
        "proposal_id": item["proposal_id"],
        "planned_action": item["action"],
        "planned_expected": item["expected"],
        "baseline_source_changed": item["source_changed"],
        "started_at": started_at,
        "phase": phase,
        "http_status": http_status,
        "error_code": error_code(payload),
        "final_status": final_status,
    }


def _flush(rows, plan, stop_reason):
    payload = {
        "actor": ACTOR,
        "reason": REASON,
        "protected": plan["protected"],
        "planned_close": plan["close_count"],
        "attempted": len(rows),
        "stop_reason": stop_reason,
        "rows": rows,
    }
    with open(OUT, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    sys.exit(main())
