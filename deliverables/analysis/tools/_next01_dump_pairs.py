"""Read-only compact dump of the 62 proposals for manual semantic review."""
from __future__ import annotations

import json
import os

PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
    "deliverables",
    "analysis",
    "jmr62-raw.json",
)


def main() -> None:
    with open(PATH, encoding="utf-8") as handle:
        payload = json.load(handle)
    for index, item in enumerate(payload["records"], 1):
        print(f"[{index:02d}] {item['proposal_id']}")
        print(
            f"  cls={item['conflict_class']} conf={item['confidence']} "
            f"created={item['created_at']} unchanged={item['all_sources_unchanged']}"
        )
        for source in item["sources"]:
            mark = "OK " if (
                source["content_hash_matches"]
                and source["evidence_updated_at_matches"]
                and source["evidence_status_matches"]
            ) else "DRIFT"
            print(
                f"  {mark} {source['memory_id'][:8]} {source['status']} "
                f"{source['memory_type']} {source['updated_at']}"
            )
            print(f"      {source['content']}")
        print()


if __name__ == "__main__":
    main()
