"""End-to-end: the real server, the real memory DB, the real enrich flag.

Read-only. Confirms:

* a normal refresh never calls a model (no cost, no latency);
* ``?enrich=true`` is accepted and degrades cleanly without a model;
* the enrich flag never changes the underlying memory set;
* the payload stays traceable to real memory ids.
"""
from __future__ import annotations

import json
import os
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
TOKEN = open(os.path.join(ROOT, "jme", "data", ".jme_token"), encoding="utf-8").read().strip()
BASE = "http://127.0.0.1:8777"


def get(path, headers=None):
    request = urllib.request.Request(BASE + path, headers=headers or {}, method="GET")
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode("utf-8", errors="replace")


def main() -> int:
    auth = {"X-API-Token": TOKEN}

    status, plain = get("/api/v1/memories/overview", auth)
    print(f"GET /overview                    -> {status}")
    print(f"  ai_enhanced={plain.get('ai_enhanced')}  eligible={plain.get('eligible_count')}")
    print(f"  excluded={plain.get('excluded_count')} reasons={plain.get('excluded_reasons')}")

    status, enriched = get("/api/v1/memories/overview?enrich=true", auth)
    print(f"GET /overview?enrich=true        -> {status}")
    print(f"  ai_enhanced={enriched.get('ai_enhanced')}  ai_model={enriched.get('ai_model')}")

    print("\n同一批记忆（enrich 不应改变数据面）:")
    for key in ("eligible_count", "excluded_count", "source_version"):
        same = plain.get(key) == enriched.get(key)
        print(f"  {key}: {'OK' if same else 'DIFFERS'}")

    print("\n可追溯性:")
    for category in enriched.get("categories", []):
        ids = [item.get("memory_id") for item in category.get("items", [])]
        bad = [item for item in ids if not item or len(str(item)) < 16]
        print(
            f"  {category['key']:<14} items={len(ids):<3} "
            f"ids_look_valid={'yes' if not bad else 'NO'}"
        )

    print("\n敏感内容未进入汇总:")
    sensitive_hits = [
        category["key"]
        for category in enriched.get("categories", [])
        for item in category.get("items", [])
        if any(
            marker in str(item.get("excerpt", "")).lower()
            for marker in ("password", "api_key", "private key", "token=")
        )
    ]
    print(f"  credential markers found: {sensitive_hits or 'none'}")

    status, _ = get("/api/v1/memories/overview?enrich=true")
    print(f"\n无 token 访问                    -> {status} (expect 401)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
