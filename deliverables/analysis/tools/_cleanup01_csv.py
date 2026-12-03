"""JMR-HISTORICAL-CLEANUP-01: build the detailed CSV from real final DB state.

READ-ONLY. Reads cleanup01-precheck/plan/results/postcheck JSON plus a
mode=ro SQLite connection, and writes JMR-HISTORICAL-CLEANUP-01-DETAILS.csv.
"""
from __future__ import annotations

import csv
import json
import os
import sqlite3
from typing import Any, Dict

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
ANALYSIS = os.path.join(ROOT, "deliverables", "analysis")
DB = os.path.join(ROOT, "jme", "data", "jme.db")
OUT = os.path.join(ROOT, "JMR-HISTORICAL-CLEANUP-01-DETAILS.csv")

PROTECTED = "jmr-CONFLICT-7605dbde9359b9ed"


def jload(name: str) -> Dict[str, Any]:
    with open(os.path.join(ANALYSIS, name), encoding="utf-8") as handle:
        return json.load(handle)


def main() -> None:
    precheck = jload("cleanup01-precheck.json")
    plan = jload("cleanup01-plan.json")
    results = jload("cleanup01-results.json")
    postcheck = jload("cleanup01-postcheck.json")
    final = jload("cleanup01-final.json")
    external_ids = {
        item["proposal_id"] for item in final["proposals"]["external_changes"]
    }

    uri = "file:" + DB.replace("\\", "/") + "?mode=ro"
    con = sqlite3.connect(uri, uri=True, timeout=15)
    con.row_factory = sqlite3.Row
    cur = con.cursor()

    plan_by_id = {item["proposal_id"]: item for item in plan["items"]}
    result_by_id = {item["proposal_id"]: item for item in results["rows"]}
    post_by_id = {
        item["proposal_id"]: item for item in postcheck["proposals"]["per_target"]
    }

    # Audit timestamps per proposal, for traceability.
    review_audits: Dict[str, Dict[str, Any]] = {}
    for row in cur.execute(
        "SELECT id, action, actor, created_at, detail_json FROM memory_audit_logs "
        "WHERE action LIKE 'P1:JMR_REVIEW:%' ORDER BY created_at"
    ).fetchall():
        try:
            detail = json.loads(row["detail_json"] or "{}")
        except ValueError:
            detail = {}
        extra = detail.get("extra") or {}
        pid = extra.get("proposal_id")
        if isinstance(pid, str):
            review_audits[pid] = {
                "audit_id": row["id"],
                "action": row["action"],
                "actor": row["actor"],
                "created_at": row["created_at"],
                "claim": extra.get("client_actor_claim"),
                "verification": extra.get("authorization_verification_result"),
                "failure_reason": detail.get("failure_reason"),
            }

    reject_audits: Dict[str, str] = {}
    for row in cur.execute(
        "SELECT detail_json, created_at FROM memory_audit_logs "
        "WHERE action='CORRECTION_REJECT' ORDER BY created_at"
    ).fetchall():
        try:
            detail = json.loads(row["detail_json"] or "{}")
        except ValueError:
            continue
        cid = detail.get("correction_id")
        if isinstance(cid, str):
            reject_audits[cid] = row["created_at"]

    rows = []
    for item in precheck["proposals"]:
        if item["status"] != "PENDING":
            continue
        pid = item["proposal_id"]
        live = cur.execute(
            "SELECT status, reason, resolved_at, resolved_by FROM memory_corrections "
            "WHERE id=?",
            (pid,),
        ).fetchone()
        planned = plan_by_id[pid]
        result = result_by_id.get(pid)
        post = post_by_id.get(pid, {})
        review = review_audits.get(pid, {})
        sources = item["sources"]
        rows.append(
            {
                "提案ID": pid,
                "规则": item["rule"],
                "冲突分类": item["conflict_class"] or "",
                "执行前状态": item["status"],
                "处理集合": "保留" if pid == PROTECTED else "关闭候选",
                "是否受保护真实冲突": "是" if pid == PROTECTED else "否",
                "来源记忆ID": " | ".join(src["memory_id"] for src in sources),
                "来源执行前状态": " | ".join(str(src["status"]) for src in sources),
                "来源内容SHA256是否一致": " | ".join(
                    "一致" if src["content_hash_matches"] else "不一致" for src in sources
                ),
                "执行前来源是否已变化": "是" if item["source_changed"] else "否",
                "执行前是否过期": "是" if item["expired"] else "否",
                "计划操作": planned["action"],
                "服务端HTTP状态": "" if result is None else result["http_status"],
                "服务端错误码": (result or {}).get("error_code") or "",
                "执行后状态": live["status"] if live else "MISSING",
                "是否由本任务处理": "是" if result is not None else "否（外部变更）",
                "是否由VOID规则处理": "是" if live and live["status"] == "VOID" else "否",
                "审核审计ID": review.get("audit_id", ""),
                "审核审计动作": review.get("action", ""),
                "审核审计时间": review.get("created_at", ""),
                "CORRECTION_REJECT审计时间": reject_audits.get(pid, ""),
                "执行后处理时间": (live["resolved_at"] if live else "") or "",
                "执行后处理者": (live["resolved_by"] if live else "") or "",
                "执行后原因": (live["reason"] if live else "") or "",
                "审核actor声明": review.get("claim", "") or "",
                "身份验证结果": review.get("verification", "") or "",
                "备注": (
                    "唯一真实冲突。方案 A 要求保持 PENDING；本轮运行未提交任何审核操作。"
                    "该提案于 2026-11-18T08:24:31Z 被外部客户端（actor 声明 JarvisAI-iOS）"
                    "改为 REJECTED，发生在本任务运行结束（08:20:23Z）之后，非本任务所为。"
                    "来源记忆内容未变化。详见总报告 §7 异常。"
                    if pid == PROTECTED
                    else (
                        "来源已合并，服务端按 source_changed 置为 VOID；未走 reject_correction。"
                        if live and live["status"] == "VOID"
                        else "经正式 JMR 审核接口 reject，提案关闭，未改写任何记忆。"
                    )
                ),
            }
        )

    with open(OUT, "w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)

    print("wrote", OUT, "rows", len(rows))
    print(
        "statuses",
        {status: sum(1 for row in rows if row["执行后状态"] == status) for status in {r["执行后状态"] for r in rows}},
    )
    con.close()


if __name__ == "__main__":
    main()
