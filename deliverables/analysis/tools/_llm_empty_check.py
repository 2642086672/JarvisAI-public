"""Verify the LLM provider handles empty content and content parts.

Run with the JME venv. No network: httpx.post is monkey-patched.
"""
from __future__ import annotations

import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
sys.path.insert(0, os.path.join(ROOT, "jme"))

import httpx  # noqa: E402

from app.services.llm.base import LLMError  # noqa: E402
from app.services.llm.openai_compatible import OpenAICompatibleProvider  # noqa: E402


class FakeResponse:
    def __init__(self, data, status_code=200):
        self._data = data
        self.status_code = status_code

    def json(self):
        return self._data


def with_response(data, status_code=200):
    def fake_post(url, json=None, headers=None, timeout=None):
        return FakeResponse(data, status_code)

    httpx.post = fake_post


def provider():
    return OpenAICompatibleProvider(
        base_url="https://example.invalid",
        api_key="sk-test",
        model="test-model",
    )


def case(name, data, *, expect_error_contains=None, expect_text=None):
    with_response(data)
    try:
        result = provider().complete([{"role": "user", "content": "hi"}])
    except LLMError as error:
        ok = expect_error_contains is not None and expect_error_contains in str(error)
        print(f"{name}: {str(error)!r} -> {'OK' if ok else 'UNEXPECTED'}")
        return
    ok = expect_text is not None and result.text == expect_text
    print(f"{name}: text={result.text!r} -> {'OK' if ok else 'UNEXPECTED'}")


def main() -> int:
    case(
        "plain string",
        {"choices": [{"message": {"content": "你好"}, "finish_reason": "stop"}], "usage": {}},
        expect_text="你好",
    )
    case(
        "content parts",
        {
            "choices": [
                {
                    "message": {"content": [{"type": "text", "text": "分片一"}, {"type": "text", "text": "分片二"}]},
                    "finish_reason": "stop",
                }
            ],
            "usage": {},
        },
        expect_text="分片一分片二",
    )
    case(
        "empty with length",
        {
            "choices": [{"message": {"content": ""}, "finish_reason": "length"}],
            "usage": {"completion_tokens": 800},
        },
        expect_error_contains="token limit",
    )
    case(
        "reasoning only",
        {
            "choices": [
                {"message": {"content": "", "reasoning_content": "思考中"}, "finish_reason": "stop"}
            ],
            "usage": {},
        },
        expect_error_contains="reasoning content",
    )
    case(
        "plain empty",
        {"choices": [{"message": {"content": ""}, "finish_reason": "stop"}], "usage": {}},
        expect_error_contains="empty answer text",
    )
    case(
        "missing message",
        {"choices": [{"finish_reason": "stop"}], "usage": {}},
        expect_error_contains="malformed",
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
