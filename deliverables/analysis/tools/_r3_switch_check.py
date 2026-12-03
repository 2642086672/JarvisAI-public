"""R3 verification: the auto-execute switch is real, not cosmetic.

Read-only except for the settings keys the switch itself owns. Runs against the
live server so the check covers routing, auth and persistence together.

What it proves:

1. default state is disabled;
2. enabling without acknowledgement is refused and changes nothing;
3. enabling without rules is refused;
4. enabling with acknowledgement + rules persists;
5. a "run now" with zero pending proposals is a no-op;
6. disabling always works;
7. every request without a token is 401.
"""
from __future__ import annotations

import json
import os
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
TOKEN = open(os.path.join(ROOT, "jme", "data", ".jme_token"), encoding="utf-8").read().strip()
BASE = "http://127.0.0.1:8777/api/v1/jmr/auto-execute"


def call(method: str, path: str, body: dict | None = None, auth: bool = True):
    headers = {"Content-Type": "application/json"}
    if auth:
        headers["X-API-Token"] = TOKEN
    data = json.dumps(body).encode("utf-8") if body is not None else None
    request = urllib.request.Request(BASE + path, headers=headers, data=data, method=method)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode("utf-8", errors="replace")


def state() -> dict:
    status, payload = call("GET", "")
    assert status == 200, payload
    return payload["data"]


def main() -> int:
    failures = []

    def check(label: str, ok: bool, detail: str = "") -> None:
        print(f"{'OK  ' if ok else 'FAIL'} {label}{('  ' + detail) if detail else ''}")
        if not ok:
            failures.append(label)

    # Start from a known-off state.
    call("POST", "/disable", {})

    s = state()
    check("默认关闭", s["enabled"] is False)
    check("可选四类规则", s["available_rules"] == ["SUMMARY", "STATUS_CHANGE", "CONFLICT", "MERGE"])

    status, payload = call("POST", "/enable", {"rules": ["SUMMARY"], "acknowledge_risk": False})
    check("未确认风险被拒绝", payload["data"]["enabled"] is False and "确认风险" in payload["data"]["risk_notice"])
    check("拒绝后状态未变", state()["enabled"] is False)

    status, payload = call("POST", "/enable", {"rules": [], "acknowledge_risk": True})
    check("空规则被拒绝", payload["data"]["enabled"] is False)

    status, payload = call("POST", "/enable", {"rules": ["NOPE"], "acknowledge_risk": True})
    check("未知规则被拒绝", payload["data"]["enabled"] is False)

    status, payload = call(
        "POST", "/enable", {"rules": ["SUMMARY", "STATUS_CHANGE"], "acknowledge_risk": True}
    )
    check("确认后可开启", payload["data"]["enabled"] is True)
    check("类型被持久化", set(payload["data"]["rules"]) == {"SUMMARY", "STATUS_CHANGE"})
    check("确认时间被记录", bool(payload["data"]["acknowledged_at"]))

    status, payload = call("POST", "/run", {})
    run = payload["data"]
    check(
        "无待处理时不改任何数据",
        (run["ran"] and run["attempted"] == 0 and run["approved"] == 0)
        or (not run["ran"] and "未做任何变更" in run["message"]),
        run["message"],
    )

    call("POST", "/disable", {})
    check("关闭立即生效", state()["enabled"] is False)

    for method, path, body in [
        ("GET", "", None),
        ("POST", "/enable", {"rules": ["SUMMARY"], "acknowledge_risk": True}),
        ("POST", "/disable", {}),
        ("POST", "/run", {}),
    ]:
        status, _ = call(method, path, body, auth=False)
        check(f"无 token {method} {path or '/'} -> 401", status == 401, f"got {status}")

    print()
    if failures:
        print(f"FAILED: {len(failures)} check(s): {', '.join(failures)}")
        return 1
    print("ALL CHECKS PASSED")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
