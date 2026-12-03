"""Read-only check of the server-side overview enricher."""
from __future__ import annotations

import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
sys.path.insert(0, os.path.join(ROOT, "jme"))

from app.config import load_settings  # noqa: E402
from app.services.memory_overview_enricher import (  # noqa: E402
    build_overview_enricher,
    build_prompt,
    has_novel_numbers,
    parse_output,
    validate_row,
)

settings = load_settings()
enricher = build_overview_enricher(settings)
print("llm_base_url set:", bool(settings.llm_base_url))
print("llm_model:", settings.llm_model or "(none)")
print("enricher configured:", enricher is not None)

print("novel number rejected:", has_novel_numbers("用户在 2026 年入职", ["用户已入职"]))
print("known number allowed:", not has_novel_numbers("用户 2026 年入职", ["用户 2026 年入职"]))

sample = '{"categories":[{"key":"profile","summary":"说明","memory_ids":["a"]}]}'
print("parse plain:", parse_output(sample))
fenced = "```json\n" + sample + "\n```"
print("parse fenced:", parse_output(fenced))
print("parse prose-wrapped:", parse_output("这是我的结果：\n" + sample + "\n希望有用。"))
print("parse garbage:", parse_output("完全不是 JSON"))

category = {
    "key": "profile",
    "title": "个人画像",
    "items": [
        {"memory_id": "m1", "excerpt": "用户喜欢跑步"},
    ],
}
ok = validate_row(
    {"key": "profile", "summary": "用户有跑步习惯", "memory_ids": ["m1"]}, category
)
print("valid row accepted:", ok)

bad_id = validate_row(
    {"key": "profile", "summary": "用户有跑步习惯", "memory_ids": ["fake"]}, category
)
print("fake id rejected:", bad_id is None)

bad_num = validate_row(
    {"key": "profile", "summary": "用户 2019 年开始跑步", "memory_ids": ["m1"]},
    category,
)
print("invented number rejected:", bad_num is None)

prompt = build_prompt(
    {
        "categories": [
            {
                "key": "profile",
                "title": "个人画像",
                "item_count": 1,
                "items": [{"memory_id": "m1", "excerpt": "用户喜欢跑步"}],
            }
        ]
    }
)
print("prompt has memory id:", "m1" in prompt)
print("prompt section count:", prompt.count("categories"))
