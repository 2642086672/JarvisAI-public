"""Validate the 62-row CSV and print report statistics (no DB access)."""
from __future__ import annotations

import csv
import json
import os
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
CSV_PATH = os.path.join(ROOT, "JMR-HISTORICAL-62-DETAILS.csv")
RAW = os.path.join(ROOT, "deliverables", "analysis", "jmr62-raw.json")

with open(CSV_PATH, encoding="utf-8-sig", newline="") as handle:
    rows = list(csv.DictReader(handle))
print("rows", len(rows))
ids = [row["提案ID"] for row in rows]
print("unique", len(set(ids)))
print("classes", Counter(row["重新分析后的分类"] for row in rows))
print("drift", sum(1 for row in rows if row["来源是否变化"].startswith("是")))
print(
    "drift ids",
    [row["提案ID"] for row in rows if row["来源是否变化"].startswith("是")],
)
print(
    "class by drift",
    Counter(
        (row["重新分析后的分类"], row["来源是否变化"])
        for row in rows
    ),
)
print("needs user", [row["提案ID"] for row in rows if row["是否需要用户判断"].startswith("是")])
print("needs check", [row["提案ID"] for row in rows if row["是否需要进一步核查"].startswith("是")])
print("current status", Counter(row["当前状态"] for row in rows))
print("rules", Counter(row["规则"] for row in rows))
with open(RAW, encoding="utf-8") as handle:
    raw = json.load(handle)
print("raw pending", raw["pending_count"])
print("all created same", len({r["created_at"] for r in raw["records"]}) == 1)
print("all expired same", len({r["expires_at"] for r in raw["records"]}) == 1)
print("fingerprints valid", sum(1 for r in raw["records"] if r["source_fingerprint_valid"]))
print("ids valid", sum(1 for r in raw["records"] if r["deterministic_id_valid"]))
print("source count distribution", Counter(len(r["sources"]) for r in raw["records"]))

