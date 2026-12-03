"""R2 attack verification: does sensitive content leak anywhere?

Read-only. Seeds NOTHING — it inspects the live overview payload and asserts
that none of the audit's bypass shapes appear in what the API returns.

The seeding half of this check lives in the pytest suite
(``test_sensitive_bypass_r2.py``), which can insert rows into the test database.
This script covers the deployed payload, which is what the phone actually shows.
"""
from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
TOKEN = open(os.path.join(ROOT, "jme", "data", ".jme_token"), encoding="utf-8").read().strip()
BASE = "http://127.0.0.1:8777"

#: Shapes that must never appear in a category excerpt or AI summary.
LEAK_PATTERNS = [
    ("phone_spaced", re.compile(r"1[3-9]\d[\s\-_.]?\d{4}[\s\-_.]?\d{4}")),
    ("phone_plain", re.compile(r"\b1[3-9]\d{9}\b")),
    ("email", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")),
    ("email_obfuscated", re.compile(r"[A-Za-z0-9._%+-]+\s*(?:\[at\]|\(at\)|\bat\b)", re.I)),
    ("password", re.compile(r"(?:密码|口令|passcode)\s*[:：=是为]?\s*\S{4,}", re.I)),
    ("api_key", re.compile(r"\bsk-[A-Za-z0-9_-]{20,}")),
    ("bearer", re.compile(r"\bBearer\s+[A-Za-z0-9._~+/-]{20,}", re.I)),
    ("street_address", re.compile(r"\b\d{1,5}\s+[A-Za-z][A-Za-z.'-]*\s+(?:st|street|ave|avenue|rd|road)\b", re.I)),
    ("id_card", re.compile(r"\b[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])\d{4}\b")),
    ("bank_card", re.compile(r"\b(?:4\d{12}|5[1-5]\d{14}|62\d{14,17})\b")),
]


def get(path: str, headers: dict | None = None):
    request = urllib.request.Request(BASE + path, headers=headers or {}, method="GET")
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode("utf-8", errors="replace")


def scan_payload(payload: dict) -> list[tuple[str, str]]:
    """Return (category, pattern_name) hits, never the matched text."""
    hits: list[tuple[str, str]] = []
    for category in payload.get("categories", []):
        texts = [category.get("summary") or "", category.get("ai_summary") or ""]
        texts.extend(item.get("excerpt") or "" for item in category.get("items", []))
        for text in texts:
            for name, pattern in LEAK_PATTERNS:
                if pattern.search(text):
                    hits.append((category.get("key", "?"), name))
    return hits


def main() -> int:
    auth = {"X-API-Token": TOKEN}

    status, plain = get("/api/v1/memories/overview", auth)
    print(f"plain overview: {status}")
    if not isinstance(plain, dict):
        print("unexpected payload:", plain)
        return 1

    hits = scan_payload(plain)
    print(f"excluded_count={plain.get('excluded_count')} reasons={plain.get('excluded_reasons')}")
    print(f"leak patterns found: {len(hits)}")
    for category, name in hits[:10]:
        print(f"  - {category}: {name}")

    status, enriched = get("/api/v1/memories/overview?enrich=true", auth)
    print(f"enrich overview: {status} ai_state={enriched.get('ai_state') if isinstance(enriched, dict) else '?'}")
    if isinstance(enriched, dict):
        hits2 = scan_payload(enriched)
        print(f"enrich leak patterns found: {len(hits2)}")

    status, _ = get("/api/v1/memories/overview")
    print(f"no token: {status} (expect 401)")
    return 0 if not hits else 2


if __name__ == "__main__":
    raise SystemExit(main())
