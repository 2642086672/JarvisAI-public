"""JMR-HISTORICAL-CLEANUP-01 Stage 1: build the per-proposal work list.

Reads only `deliverables/analysis/cleanup01-precheck.json` (produced read-only)
and writes `deliverables/analysis/cleanup01-plan.json`. No DB access at all.
"""
from __future__ import annotations

import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
SRC = os.path.join(ROOT, "deliverables", "analysis", "cleanup01-precheck.json")
OUT = os.path.join(ROOT, "deliverables", "analysis", "cleanup01-plan.json")

# Re-verified classification fixed by JARVIS-NEXT-01-C (per-proposal evidence in
# JMR-HISTORICAL-62-DETAILS.csv). This script does not re-judge semantics; it
# verifies each row against the CURRENT database state.
PROTECTED = "jmr-CONFLICT-7605dbde9359b9ed"


def main() -> None:
    with open(SRC, encoding="utf-8") as handle:
        precheck = json.load(handle)

    by_id = {item["proposal_id"]: item for item in precheck["proposals"]}
    pending = [item for item in precheck["proposals"] if item["status"] == "PENDING"]

    items = []
    anomalies = []
    for item in pending:
        pid = item["proposal_id"]
        if pid == PROTECTED:
            items.append(
                {
                    "proposal_id": pid,
                    "set": "keep",
                    "action": "none",
                    "expected": "PENDING",
                    "reason": "唯一真实冲突：回答风格“简洁”与“充分”的偏好张力，需负责人判断。",
                    "eligible": False,
                    "checked_status": item["status"],
                    "source_changed": item["source_changed"],
                    "expired": item["expired"],
                }
            )
            continue
        if item["status"] != "PENDING":
            anomalies.append(
                {"proposal_id": pid, "issue": "not_pending", "status": item["status"]}
            )
            continue
        if item["expired"]:
            anomalies.append({"proposal_id": pid, "issue": "expired"})
            continue
        if item["rule"] not in {"CONFLICT", "STATUS_CHANGE"}:
            anomalies.append(
                {"proposal_id": pid, "issue": "unexpected_rule", "rule": item["rule"]}
            )
            continue
        items.append(
            {
                "proposal_id": pid,
                "set": "close",
                "action": "reject",
                "expected": "REJECTED",
                "reason": (
                    "来源已合并：审核会先触发来源再验证并把提案置为 VOID。"
                    if item["source_changed"]
                    else "复核为非冲突（重复表达/不再可比），关闭建议不改写任何记忆。"
                ),
                "eligible": True,
                "checked_status": item["status"],
                "source_changed": item["source_changed"],
                "expired": item["expired"],
            }
        )

    close = [item for item in items if item["set"] == "close"]
    keep = [item for item in items if item["set"] == "keep"]

    payload = {
        "source": SRC,
        "checked_at": precheck["checked_at"],
        "total_pending": len(pending),
        "keep_count": len(keep),
        "close_count": len(close),
        "close_source_changed": sum(1 for item in close if item["source_changed"]),
        "close_source_stable": sum(1 for item in close if not item["source_changed"]),
        "protected": PROTECTED,
        "protected_present": PROTECTED in by_id,
        "protected_status": by_id[PROTECTED]["status"] if PROTECTED in by_id else None,
        "anomalies": anomalies,
        "items": items,
    }

    with open(OUT, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)

    print("pending", len(pending))
    print("keep", len(keep), "close", len(close))
    print(
        "close source_changed",
        payload["close_source_changed"],
        "stable",
        payload["close_source_stable"],
    )
    print("anomalies", len(anomalies))
    print("protected", payload["protected_present"], payload["protected_status"])
    if anomalies:
        print(json.dumps(anomalies, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
