"""Read-only check that the overview never spends money unless asked."""
from __future__ import annotations

import json
import os
import sqlite3
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DB = os.path.join(ROOT, "jme", "data", "jme.db")
TOKEN = open(os.path.join(ROOT, "jme", "data", ".jme_token"), encoding="utf-8").read().strip()
BASE = "http://127.0.0.1:8777"


def get(path: str, headers: dict | None = None):
    request = urllib.request.Request(BASE + path, headers=headers or {}, method="GET")
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode("utf-8", errors="replace")


def usage_rows() -> int:
    con = sqlite3.connect("file:" + DB.replace("\\", "/") + "?mode=ro", uri=True)
    try:
        return con.execute("SELECT COUNT(*) FROM llm_usage_log").fetchone()[0]
    except sqlite3.OperationalError:
        return -1
    finally:
        con.close()


def main() -> int:
    auth = {"X-API-Token": TOKEN}

    before = usage_rows()
    status, plain = get("/api/v1/memories/overview", auth)
    after = usage_rows()

    print("plain status:", status)
    print("ai_enhanced:", plain.get("ai_enhanced"))
    print("llm usage rows:", before, "->", after)
    print("no model call on refresh:", before == after)

    status, enriched = get("/api/v1/memories/overview?enrich=true", auth)
    print("enrich status:", status, "ai_enhanced:", enriched.get("ai_enhanced"))
    print("categories with ai_summary:",
          sum(1 for c in enriched.get("categories", []) if c.get("ai_summary")))

    # Both payloads must describe the same underlying memory set.
    for key in ("eligible_count", "excluded_count", "source_version"):
        print(f"  {key} identical: {plain.get(key) == enriched.get(key)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
