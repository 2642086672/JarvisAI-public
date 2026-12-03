"""Read-only check that the enrich flag is wired and still write-free."""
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
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode("utf-8", errors="replace")


def main() -> int:
    auth = {"X-API-Token": TOKEN}

    status, plain = get("/api/v1/memories/overview", auth)
    print("plain:", status, "ai_enhanced=", plain.get("ai_enhanced"))

    status, enriched = get("/api/v1/memories/overview?enrich=true", auth)
    print("enrich:", status, "ai_enhanced=", enriched.get("ai_enhanced"),
          "ai_model=", enriched.get("ai_model"))

    # Same underlying data either way: the enrich flag must not change counts.
    for key in ("eligible_count", "excluded_count", "source_version"):
        same = plain.get(key) == enriched.get(key)
        print(f"  {key}: {plain.get(key)} == {enriched.get(key)} -> {same}")

    status, unauth = get("/api/v1/memories/overview?enrich=true")
    print("no token:", status)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
