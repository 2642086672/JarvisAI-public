"""JARVIS-NEXT-01 read-only extraction of the 62 pending JMR proposals.

STRICTLY READ-ONLY:
  * opens SQLite with ``mode=ro`` (no writes even if a statement were wrong);
  * issues SELECT only;
  * never calls the JME/JMR HTTP surface.

Output: ``deliverables/analysis/jmr62-raw.json`` with every proposal, both
source memories (current state), the captured evidence and a recomputed hash.
"""
from __future__ import annotations

import hashlib
import json
import os
import sqlite3
from typing import Any, Dict, List, Optional

HERE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DB = os.path.join(HERE, "jme", "data", "jme.db")
OUT_DIR = os.path.join(HERE, "deliverables", "analysis")
OUT = os.path.join(OUT_DIR, "jmr62-raw.json")


def sha256_text(value: str) -> str:
    return hashlib.sha256((value or "").encode("utf-8")).hexdigest()


def load_json(raw: Optional[str]) -> Dict[str, Any]:
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
    except (TypeError, ValueError):
        return {}
    return parsed if isinstance(parsed, dict) else {}


def fingerprint_of(evidence: List[Dict[str, Any]]) -> str:
    material = json.dumps(evidence, ensure_ascii=False, sort_keys=True, default=str)
    return hashlib.sha256(material.encode("utf-8")).hexdigest()


def deterministic_id(rule: str, source_ids: List[str]) -> str:
    ordered = sorted(set(str(item) for item in source_ids))
    material = "\x1f".join((rule, *ordered, "jmr-v1"))
    return f"jmr-{rule}-{hashlib.sha256(material.encode('utf-8')).hexdigest()[:16]}"


def main() -> None:
    uri = "file:" + DB.replace("\\", "/") + "?mode=ro"
    con = sqlite3.connect(uri, uri=True)
    con.row_factory = sqlite3.Row
    cur = con.cursor()

    counts = {
        "schema_max_version": cur.execute(
            "SELECT MAX(version) FROM schema_migrations"
        ).fetchone()[0],
        "memory_records": {
            row[0]: row[1]
            for row in cur.execute(
                "SELECT status, COUNT(*) FROM memory_records GROUP BY status"
            )
        },
        "memory_corrections": {
            row[0]: row[1]
            for row in cur.execute(
                "SELECT status, COUNT(*) FROM memory_corrections GROUP BY status"
            )
        },
        "memory_candidates": {
            row[0]: row[1]
            for row in cur.execute(
                "SELECT status, COUNT(*) FROM memory_candidates GROUP BY status"
            )
        },
        "memory_summaries": {
            row[0]: row[1]
            for row in cur.execute(
                "SELECT status, COUNT(*) FROM memory_summaries GROUP BY status"
            )
        },
        "memory_merges": {
            row[0]: row[1]
            for row in cur.execute(
                "SELECT status, COUNT(*) FROM memory_merges GROUP BY status"
            )
        },
    }

    rows = cur.execute(
        "SELECT * FROM memory_corrections WHERE status='PENDING' "
        "ORDER BY created_at, id"
    ).fetchall()

    records: List[Dict[str, Any]] = []
    for row in rows:
        rowd = dict(row)
        meta = load_json(rowd.get("metadata_json"))
        before = load_json(rowd.get("before_state_json"))
        after = load_json(rowd.get("after_state_json"))
        source_ids = [str(x) for x in (meta.get("source_memory_ids") or [])]
        evidence = meta.get("evidence") if isinstance(meta.get("evidence"), list) else []
        evidence_by_id = {
            str(item.get("memory_id")): item
            for item in evidence
            if isinstance(item, dict)
        }

        sources = []
        for memory_id in source_ids:
            mem = cur.execute(
                "SELECT id, memory_type, content, summary, status, created_at, "
                "updated_at, merged_into, forgotten_at, metadata_json "
                "FROM memory_records WHERE id=?",
                (memory_id,),
            ).fetchone()
            ev = evidence_by_id.get(memory_id, {})
            current_hash = sha256_text(mem["content"]) if mem is not None else None
            expected_hash = ev.get("content_sha256")
            sources.append(
                {
                    "memory_id": memory_id,
                    "exists": mem is not None,
                    "memory_type": mem["memory_type"] if mem else None,
                    "content": mem["content"] if mem else None,
                    "summary": mem["summary"] if mem else None,
                    "status": mem["status"] if mem else None,
                    "created_at": mem["created_at"] if mem else None,
                    "updated_at": mem["updated_at"] if mem else None,
                    "merged_into": mem["merged_into"] if mem else None,
                    "forgotten_at": mem["forgotten_at"] if mem else None,
                    "metadata": load_json(mem["metadata_json"]) if mem else {},
                    "evidence_status": ev.get("status"),
                    "evidence_updated_at": ev.get("updated_at"),
                    "evidence_content_sha256": expected_hash,
                    "current_content_sha256": current_hash,
                    "content_hash_matches": (
                        expected_hash is not None and expected_hash == current_hash
                    ),
                    "evidence_updated_at_matches": (
                        mem is not None
                        and str(ev.get("updated_at") or "")
                        == str(mem["updated_at"] or "")
                    ),
                    "evidence_status_matches": (
                        mem is not None
                        and str(ev.get("status") or "") == str(mem["status"] or "")
                    ),
                }
            )

        records.append(
            {
                "proposal_id": rowd["id"],
                "status": rowd["status"],
                "reason": rowd["reason"],
                "source": rowd["source"],
                "created_at": rowd["created_at"],
                "detected_at": rowd["detected_at"],
                "expires_at": meta.get("expires_at"),
                "memory_id_a": rowd["memory_id_a"],
                "memory_id_b": rowd["memory_id_b"],
                "chosen_memory_id": rowd["chosen_memory_id"],
                "corrected_content": rowd["corrected_content"],
                "rule": meta.get("rule"),
                "rule_version": meta.get("rule_version"),
                "algorithm_version": meta.get("algorithm_version"),
                "conflict_class": meta.get("conflict_class"),
                "confidence": meta.get("confidence"),
                "claim_type": meta.get("claim_type"),
                "sensitivity": meta.get("sensitivity"),
                "generation": meta.get("generation"),
                "task_id": meta.get("task_id"),
                "run_id": meta.get("run_id"),
                "source_fingerprint": meta.get("source_fingerprint"),
                "source_fingerprint_recomputed": fingerprint_of(evidence),
                "source_fingerprint_valid": (
                    meta.get("source_fingerprint") is not None
                    and fingerprint_of(evidence) == meta.get("source_fingerprint")
                ),
                "deterministic_id_recomputed": deterministic_id(
                    str(meta.get("rule") or ""), source_ids
                ),
                "deterministic_id_valid": (
                    deterministic_id(str(meta.get("rule") or ""), source_ids)
                    == rowd["id"]
                ),
                "source_watermark": meta.get("source_watermark"),
                "projection_digest": meta.get("projection_digest"),
                "lineage": meta.get("lineage") or [],
                "evidence": evidence,
                "before_state": before,
                "after_state": after,
                "source_memory_ids": source_ids,
                "sources": sources,
                "all_sources_unchanged": all(
                    item["content_hash_matches"]
                    and item["evidence_updated_at_matches"]
                    and item["evidence_status_matches"]
                    for item in sources
                )
                and len(sources) == len(evidence),
            }
        )

    os.makedirs(OUT_DIR, exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as handle:
        json.dump(
            {"counts": counts, "pending_count": len(records), "records": records},
            handle,
            ensure_ascii=False,
            indent=2,
        )
    print("wrote", OUT)
    print("pending", len(records))
    print("counts", json.dumps(counts, ensure_ascii=False))
    print(
        "all_sources_unchanged",
        sum(1 for item in records if item["all_sources_unchanged"]),
        "/",
        len(records),
    )
    con.close()


if __name__ == "__main__":
    main()

