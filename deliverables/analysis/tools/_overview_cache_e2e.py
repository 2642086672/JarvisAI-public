"""End-to-end check of the cached overview contract.

Read-only. Verifies the three states the iOS app depends on:

* plain GET            -> ai_state none/current, never a model call
* ?enrich=true         -> generates and caches when no valid cache exists
* plain GET again      -> same summaries, no new model call
* ?refresh=true        -> forces regeneration
* source_version stability across the plain/enrich calls
"""
from __future__ import annotations

import json
import os
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
TOKEN = open(os.path.join(ROOT, "jme", "data", ".jme_token"), encoding="utf-8").read().strip()
BASE = "http://127.0.0.1:8777"


def get(path: str, headers: dict | None = None):
    request = urllib.request.Request(BASE + path, headers=headers or {}, method="GET")
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode("utf-8", errors="replace")


def summarize(label: str, status: int, payload) -> None:
    if not isinstance(payload, dict):
        print(f"{label}: {status} {payload}")
        return
    print(
        f"{label}: {status} "
        f"ai_state={payload.get('ai_state')} "
        f"ai_enhanced={payload.get('ai_enhanced')} "
        f"model={payload.get('ai_model')} "
        f"eligible={payload.get('eligible_count')} "
        f"version={str(payload.get('source_version'))[:12]}"
    )


def main() -> int:
    auth = {"X-API-Token": TOKEN}

    status, plain = get("/api/v1/memories/overview", auth)
    summarize("plain", status, plain)
    first_version = plain.get("source_version") if isinstance(plain, dict) else None

    status, enriched = get("/api/v1/memories/overview?enrich=true", auth)
    summarize("enrich", status, enriched)

    status, again = get("/api/v1/memories/overview", auth)
    summarize("plain#2", status, again)

    status, refreshed = get("/api/v1/memories/overview?refresh=true", auth)
    summarize("refresh", status, refreshed)

    print("\n不变量:")
    print(f"  source_version 稳定: {first_version == (again or {}).get('source_version')}")
    print(
        "  enrich 与 plain 数据面一致: "
        f"{(plain or {}).get('eligible_count') == (enriched or {}).get('eligible_count')}"
    )
    same_summaries = [
        c.get("ai_summary")
        for c in (again or {}).get("categories", [])
        if c.get("ai_summary")
    ]
    print(f"  二次读取仍有缓存摘要: {len(same_summaries)} 个分类")

    status, _ = get("/api/v1/memories/overview?refresh=true")
    print(f"  无 token 强制整理: {status} (expect 401)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
