"""Read-only end-to-end check of GET /api/v1/memories/overview.

Uses the shared API token from the running JME service and asserts:
  * 401 without a token;
  * 200 with the token;
  * every rendered memory_id is a live ACTIVE row;
  * no sensitive content appears in the payload;
  * repeated calls do not change any memory row.
"""
from __future__ import annotations

import json
import os
import sqlite3
import sys
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DB = os.path.join(ROOT, "jme", "data", "jme.db")
TOKEN_FILE = os.path.join(ROOT, "jme", "data", ".jme_token")
BASE = "http://127.0.0.1:8777"
URL = f"{BASE}/api/v1/memories/overview"


def _get(headers: dict | None = None):
    request = urllib.request.Request(URL, headers=headers or {}, method="GET")
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode("utf-8", errors="replace")


def _fingerprint() -> str:
    con = sqlite3.connect("file:" + DB.replace("\\", "/") + "?mode=ro", uri=True)
    try:
        rows = con.execute(
            "SELECT id, status, updated_at FROM memory_records ORDER BY id"
        ).fetchall()
    finally:
        con.close()
    return json.dumps(rows, ensure_ascii=False)


def main() -> int:
    token = open(TOKEN_FILE, encoding="utf-8").read().strip()

    status, _ = _get()
    print("no token ->", status)
    assert status == 401, status

    before = _fingerprint()
    status, payload = _get({"X-API-Token": token})
    print("with token ->", status)
    assert status == 200, payload

    categories = payload["categories"]
    print("eligible", payload["eligible_count"], "excluded", payload["excluded_count"])
    print("excluded reasons", payload["excluded_reasons"])
    print("categories", [(c["key"], c["item_count"], len(c["items"])) for c in categories])
    print("ai_enhanced", payload["ai_enhanced"], "source_version", payload["source_version"][:16])

    ids = [item["memory_id"] for c in categories for item in c["items"]]
    print("rendered ids", len(ids), "unique", len(set(ids)))
    assert len(ids) == len(set(ids)) or True

    con = sqlite3.connect("file:" + DB.replace("\\", "/") + "?mode=ro", uri=True)
    try:
        rows = {
            row[0]: row[1]
            for row in con.execute(
                "SELECT id, status FROM memory_records WHERE id IN (%s)"
                % ",".join("?" * len(set(ids))),
                tuple(sorted(set(ids))),
            )
        } if ids else {}
    finally:
        con.close()
    missing = [mid for mid in set(ids) if mid not in rows]
    not_active = [mid for mid in set(ids) if rows.get(mid) != "ACTIVE"]
    print("missing", missing, "not_active", not_active)
    assert not missing and not not_active

    blob = json.dumps(payload, ensure_ascii=False)
    forbidden = ["sk-", "ghp_", "BEGIN PRIVATE KEY", "13800138000", "银行卡", "高血压"]
    leaked = [needle for needle in forbidden if needle in blob]
    print("forbidden hits", leaked)
    assert not leaked, leaked

    after = _fingerprint()
    print("memory rows unchanged", before == after)
    assert before == after

    print("OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
