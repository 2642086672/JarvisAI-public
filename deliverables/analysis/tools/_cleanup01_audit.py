"""READ-ONLY: audit delta and per-proposal audit evidence for cleanup-01."""
from __future__ import annotations

import json
import os
import sqlite3
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DB = os.path.join(ROOT, "jme", "data", "jme.db")
OUT = os.path.join(ROOT, "deliverables", "analysis", "cleanup01-audit.json")

# Baseline captured with _next01_counts.py immediately BEFORE this task's
# first write (2026-11-18, same session, read-only).
BASELINE = {
    "CORRECTION_REJECT": 2,
    "CORRECTION_RESOLVE": 10,
    "P1:JMR_REVIEW:APPROVED": 5,
    "P1:JMR_REVIEW:REJECTED": 1,
    "P1:JMR_REVIEW:DENIED": 1,
    "P1:JMR_PROPOSAL:SUCCEEDED": 70,
    "P1:JMR_REFLECTION:SUCCEEDED": 1,
    "P1:JMR_COST:SUCCEEDED": 1,
    "UPDATE": 4,
    "SOFT_DELETE": 3,
    "ARCHIVE": 1,
    "RESTORE": 1,
    "FORGET_REQUESTED": 2,
    "FORGET_APPROVED": 2,
    "FORGET_EXECUTED": 2,
    "CREATE": 180,
    "AUTO_UPDATE": 3,
    "AUTO_MERGE_CONFIRM": 3,
    "AUTO_MERGE_SOURCE": 7,
}

ACTORS = {"JarvisAI-HistoricalCleanup", "svc:jmr-review-bridge"}


def main() -> None:
    uri = "file:" + DB.replace("\\", "/") + "?mode=ro"
    con = sqlite3.connect(uri, uri=True, timeout=15)
    con.row_factory = sqlite3.Row
    cur = con.cursor()

    current = {
        row[0]: row[1]
        for row in cur.execute(
            "SELECT action, COUNT(*) FROM memory_audit_logs GROUP BY action"
        )
    }
    delta = {
        action: current.get(action, 0) - BASELINE.get(action, 0)
        for action in sorted(set(current) | set(BASELINE))
        if current.get(action, 0) - BASELINE.get(action, 0) != 0
    }

    identity = Counter()
    claims = Counter()
    for row in cur.execute(
        "SELECT action, actor, detail_json FROM memory_audit_logs "
        "WHERE action LIKE 'P1:JMR_REVIEW:%'"
    ).fetchall():
        try:
            detail = json.loads(row["detail_json"] or "{}")
        except ValueError:
            detail = {}
        extra = detail.get("extra") or {}
        if extra.get("client_actor_claim") == "JarvisAI-HistoricalCleanup":
            identity[
                (
                    row["actor"],
                    extra.get("authentication_level"),
                    extra.get("authorization_verification_result"),
                )
            ] += 1
            claims[row["action"]] += 1

    reject_actor = Counter()
    for row in cur.execute(
        "SELECT actor FROM memory_audit_logs WHERE action='CORRECTION_REJECT'"
    ).fetchall():
        reject_actor[row["actor"]] += 1

    payload = {
        "baseline": BASELINE,
        "current": current,
        "delta": delta,
        "cleanup_review_identity": [
            {"actor": key[0], "level": key[1], "verification": key[2], "count": count}
            for key, count in identity.items()
        ],
        "cleanup_review_actions": dict(claims),
        "correction_reject_actors": dict(reject_actor),
    }
    with open(OUT, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)

    print("delta", json.dumps(delta, ensure_ascii=False))
    print("identity", payload["cleanup_review_identity"])
    print("actions", payload["cleanup_review_actions"])
    print("reject actors", payload["correction_reject_actors"])
    con.close()


if __name__ == "__main__":
    main()
