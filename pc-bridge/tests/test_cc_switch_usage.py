"""Contract tests for the read-only CC Switch usage endpoints (COST-CCSWITCH-01).

Everything runs against a temporary SQLite fixture that mirrors the real
``cc-switch.db`` schema, plus a sentinel credential in the provider table. The
real ``~/.jarvis-bridge`` and ``~/.cc-switch`` are never opened here.
"""

from __future__ import annotations

import json
import os
import shutil
import sqlite3
import tempfile
import unittest
from datetime import date, datetime, time as day_time, timedelta
from decimal import Decimal
from pathlib import Path

import cc_switch_usage
import server as server_module
from cc_switch_usage import (
    DEFAULT_DAYS,
    DEFAULT_LIMIT,
    build_logs,
    build_summary,
    default_db_path,
    money,
    read_config_option,
    resolve_db_path,
    to_decimal,
)
from config import ConfigError, load_workspaces
from server import API_PREFIX
from tests.support import TEST_TMP_ROOT, BridgeTestCase

SENTINEL = "sk-DO-NOT-LEAK-123"
SECRET_COLUMN = "settings_config"  # fixture fidelity only: never selected by the module

SUMMARY_KEYS = {"available", "reason", "days", "currency", "as_of",
                "totals", "by_app", "by_model", "daily_trend"}
TOTALS_KEYS = {"today_usd", "month_usd", "range_usd", "request_count", "input_tokens",
               "output_tokens", "cache_read_tokens", "cache_creation_tokens"}
BY_APP_KEYS = {"app_type", "request_count", "total_cost_usd", "input_tokens",
               "output_tokens", "cache_read_tokens", "cache_creation_tokens"}
BY_MODEL_KEYS = {"model", "provider_name", "request_count", "total_cost_usd"}
TREND_KEYS = {"date", "request_count", "total_cost_usd"}
LOG_KEYS = {"request_id", "created_at", "app_type", "provider_name", "model", "status_code",
            "input_tokens", "output_tokens", "cache_read_tokens", "cache_creation_tokens",
            "total_cost_usd", "data_source"}

SUMMARY_URL = API_PREFIX + "usage/cc-switch/summary"
LOGS_URL = API_PREFIX + "usage/cc-switch/logs"

SCHEMA_SQL = """
CREATE TABLE providers (
    id TEXT NOT NULL,
    app_type TEXT NOT NULL,
    name TEXT NOT NULL,
    settings_config TEXT NOT NULL,
    website_url TEXT,
    category TEXT,
    created_at INTEGER,
    sort_index INTEGER,
    notes TEXT,
    icon TEXT,
    icon_color TEXT,
    meta TEXT NOT NULL DEFAULT '{}',
    is_current BOOLEAN NOT NULL DEFAULT 0,
    in_failover_queue BOOLEAN NOT NULL DEFAULT 0,
    "cost_multiplier" TEXT NOT NULL DEFAULT '1.0',
    "limit_daily_usd" TEXT,
    "limit_monthly_usd" TEXT,
    "provider_type" TEXT,
    PRIMARY KEY (id, app_type)
);
CREATE TABLE proxy_request_logs (
    request_id TEXT PRIMARY KEY,
    provider_id TEXT NOT NULL,
    app_type TEXT NOT NULL,
    model TEXT NOT NULL,
    request_model TEXT,
    pricing_model TEXT,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens INTEGER NOT NULL DEFAULT 0,
    cache_creation_tokens INTEGER NOT NULL DEFAULT 0,
    input_token_semantics INTEGER NOT NULL DEFAULT 0,
    input_cost_usd TEXT NOT NULL DEFAULT '0',
    output_cost_usd TEXT NOT NULL DEFAULT '0',
    cache_read_cost_usd TEXT NOT NULL DEFAULT '0',
    cache_creation_cost_usd TEXT NOT NULL DEFAULT '0',
    total_cost_usd TEXT NOT NULL DEFAULT '0',
    latency_ms INTEGER NOT NULL,
    first_token_ms INTEGER,
    duration_ms INTEGER,
    status_code INTEGER NOT NULL,
    error_message TEXT,
    session_id TEXT,
    provider_type TEXT,
    is_streaming INTEGER NOT NULL DEFAULT 0,
    cost_multiplier TEXT NOT NULL DEFAULT '1.0',
    created_at INTEGER NOT NULL,
    data_source TEXT NOT NULL DEFAULT 'proxy'
);
CREATE TABLE usage_daily_rollups (
    date TEXT NOT NULL,
    app_type TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    model TEXT NOT NULL,
    request_model TEXT NOT NULL DEFAULT '',
    pricing_model TEXT NOT NULL DEFAULT '',
    request_count INTEGER NOT NULL DEFAULT 0,
    success_count INTEGER NOT NULL DEFAULT 0,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens INTEGER NOT NULL DEFAULT 0,
    cache_creation_tokens INTEGER NOT NULL DEFAULT 0,
    total_cost_usd TEXT NOT NULL DEFAULT '0',
    avg_latency_ms INTEGER NOT NULL DEFAULT 0,
    "input_token_semantics" INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (date, app_type, provider_id, model, request_model, pricing_model)
);
"""

PROVIDERS = [
    ("p-open", "opencode", "OpenCode Provider"),
    ("p-codex", "codex", "Codex Provider"),
    ("p-wb", "workbuddy", "WorkBuddy Provider"),
    ("p-zc", "zcode", "ZCode Provider"),
]

# offset_days, source, app_type, provider_id, model, count, in, out, cache_read,
# cache_create, cost_text.  "rollup" rows live on the day that the rollup table
# covers; "log" rows are newer than the rollup cutoff.
FIXTURE = [
    (4, "rollup", "codex", "p-codex", "gpt-5-codex", 3, 300, 30, 400, 5, "0.150000"),
    (3, "rollup", "opencode", "p-open", "claude-sonnet-5-5", 10, 1000, 100, 20000, 200, "0.1"),
    (3, "rollup", "opencode", "p-open", "claude-sonnet-5-5", 5, 500, 50, 10000, 100, "0.2"),
    (3, "rollup", "workbuddy", "p-wb", "glm-5", 2, 20, 2, 0, 0, "0.250000"),
    (0, "log", "zcode", "p-zc", "claude-sonnet-5-5", 1, 216, 70705, 31093402, 1094698, "0.050000"),
    (0, "log", "zcode", "p-zc", "gpt-6.1-terra", 1, 10, 20, 0, 0, "0.030000"),
    (1, "log", "opencode", "p-open", "claude-sonnet-5-5", 1, 1, 1, 1, 1, "0.400000"),
    (2, "log", "opencode", "p-open", "claude-sonnet-5-5", 1, 1, 1, 1, 1, "0.400000"),
    (2, "log", "dsh", "p-unknown", "deepseek-v4", 1, 2, 3, 4, 5, ""),
]

# Rows that must never reach the summary: they sit on days already covered by
# the rollups, so counting them would double-charge those days.
DISTRACTORS = [
    (3, "log", "opencode", "p-open", "claude-sonnet-5-5", 1, 9, 9, 9, 9, "5.000000"),
    (4, "log", "codex", "p-codex", "gpt-5-codex", 1, 9, 9, 9, 9, "9.990000"),
]


def _epoch(day: date, hour: int = 12, minute: int = 0) -> int:
    return int(datetime.combine(day, day_time(hour, minute)).timestamp())


def build_fixture_db(path: Path, today: date) -> None:
    connection = sqlite3.connect(str(path))
    try:
        connection.executescript(SCHEMA_SQL)
        connection.executemany(
            "INSERT INTO providers (id, app_type, name, %s) VALUES (?, ?, ?, ?)" % SECRET_COLUMN,
            [(pid, app, name, SENTINEL) for pid, app, name in PROVIDERS],
        )
        rollups = []
        logs = []
        for index, (offset, source, app, provider, model, count, tin, tout, cread, ccreate,
                    cost) in enumerate(FIXTURE):
            day = today - timedelta(days=offset)
            if source == "rollup":
                rollups.append((day.isoformat(), app, provider, model, "", "std" if index % 2 else "batch",
                                count, tin, tout, cread, ccreate, cost))
            else:
                logs.append((f"req_{index}", provider, app, model, tin, tout, cread, ccreate, cost,
                             _epoch(day, minute=index),
                             "zcode_session" if app == "zcode" else f"{app}_session"))
        for index, (offset, _source, app, provider, model, _count, tin, tout, cread, ccreate,
                    cost) in enumerate(DISTRACTORS):
            day = today - timedelta(days=offset)
            logs.append((f"req_distractor_{index}", provider, app, model, tin, tout, cread, ccreate,
                         cost, _epoch(day, minute=index), f"{app}_session"))
        connection.executemany(
            "INSERT INTO usage_daily_rollups (date, app_type, provider_id, model, request_model,"
            " pricing_model, request_count, input_tokens, output_tokens, cache_read_tokens,"
            " cache_creation_tokens, total_cost_usd) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            rollups,
        )
        connection.executemany(
            "INSERT INTO proxy_request_logs (request_id, provider_id, app_type, model, input_tokens,"
            " output_tokens, cache_read_tokens, cache_creation_tokens, total_cost_usd, latency_ms,"
            " status_code, created_at, data_source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 200, ?, ?)",
            logs,
        )
        connection.execute(
            "UPDATE proxy_request_logs SET status_code = 500 WHERE request_id = 'req_7'")
        connection.commit()
    finally:
        connection.close()


def _rows(today: date, days: int) -> list[tuple]:
    window_start = today - timedelta(days=days - 1)
    selected = []
    for row in FIXTURE:
        day = today - timedelta(days=row[0])
        if window_start <= day <= today:
            selected.append((day, row))
    return selected


def _sum(rows, index: int):
    total = Decimal(0)
    for _day, row in rows:
        total += to_decimal(row[index])
    return total


class CcSwitchUsageTestCase(BridgeTestCase):
    """Fixture DB is created before the shared bridge server is started."""

    def setUp(self) -> None:
        self.today = date.today()
        self.db_dir = Path(tempfile.mkdtemp(prefix="ccswitch-db-", dir=str(TEST_TMP_ROOT)))
        self.addCleanup(shutil.rmtree, self.db_dir, True)
        self.db_path = self.db_dir / "cc-switch.db"
        build_fixture_db(self.db_path, self.today)
        self.cc_switch_db_path = str(self.db_path)
        super().setUp()

    # -- helpers ---------------------------------------------------------
    def summary(self, query: str = "") -> tuple[int, dict]:
        return self.auth("GET", SUMMARY_URL + query)

    def logs(self, query: str = "") -> tuple[int, dict]:
        return self.auth("GET", LOGS_URL + query)

    def day(self, offset: int) -> date:
        return self.today - timedelta(days=offset)

    # -- summary contract ------------------------------------------------
    def test_summary_totals_currency_and_shape(self) -> None:
        status, body = self.summary("?days=30")
        self.assertEqual(status, 200)
        self.assertEqual(set(body), SUMMARY_KEYS)
        self.assertTrue(body["available"])
        self.assertIsNone(body["reason"])
        self.assertEqual(body["days"], 30)
        self.assertEqual(body["currency"], "USD")
        self.assertRegex(body["as_of"], r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")
        self.assertEqual(set(body["totals"]), TOTALS_KEYS)

        rows = _rows(self.today, 30)
        month_start = self.today.replace(day=1)
        month_rows = [(day, row) for day, row in rows if day >= month_start]
        totals = body["totals"]
        self.assertEqual(totals["today_usd"], 0.08)
        self.assertEqual(totals["range_usd"], 1.58)
        self.assertEqual(totals["month_usd"], float(_sum(month_rows, 10).quantize(Decimal("0.000001"))))
        self.assertEqual(totals["request_count"], 25)
        self.assertEqual(totals["input_tokens"], 2050)
        self.assertEqual(totals["output_tokens"], 70912)
        self.assertEqual(totals["cache_read_tokens"], 31123808)
        self.assertEqual(totals["cache_creation_tokens"], 1095010)

    def test_by_app_and_by_model_aggregation_and_order(self) -> None:
        _status, body = self.summary("?days=30")
        self.assertEqual(set(body["by_app"][0]), BY_APP_KEYS)
        self.assertEqual(set(body["by_model"][0]), BY_MODEL_KEYS)

        apps = body["by_app"]
        self.assertEqual([item["app_type"] for item in apps],
                         ["opencode", "workbuddy", "codex", "zcode", "dsh"])
        opencode = apps[0]
        self.assertEqual(opencode["request_count"], 17)
        self.assertEqual(opencode["total_cost_usd"], 1.1)
        self.assertEqual(opencode["input_tokens"], 1502)
        self.assertEqual(opencode["output_tokens"], 152)
        self.assertEqual(opencode["cache_read_tokens"], 30002)
        self.assertEqual(opencode["cache_creation_tokens"], 302)
        self.assertEqual(apps[1]["total_cost_usd"], 0.25)
        self.assertEqual(apps[2]["total_cost_usd"], 0.15)
        self.assertEqual(apps[3]["total_cost_usd"], 0.08)
        self.assertEqual(apps[4]["total_cost_usd"], 0.0)

        models = body["by_model"]
        self.assertEqual([item["model"] for item in models],
                         ["claude-sonnet-5-5", "glm-5", "gpt-5-codex", "gpt-6.1-terra", "deepseek-v4"])
        top = models[0]
        self.assertEqual(top["provider_name"], "OpenCode Provider")
        self.assertEqual(top["request_count"], 18)
        self.assertEqual(top["total_cost_usd"], 1.15)
        self.assertEqual(models[1]["provider_name"], "WorkBuddy Provider")
        self.assertEqual(models[2]["provider_name"], "Codex Provider")
        self.assertEqual(models[3]["provider_name"], "ZCode Provider")
        self.assertIsNone(models[4]["provider_name"])

    def test_daily_trend_is_ascending_and_window_scoped(self) -> None:
        _status, body = self.summary("?days=30")
        trend = body["daily_trend"]
        self.assertEqual(set(trend[0]), TREND_KEYS)
        self.assertEqual([item["date"] for item in trend],
                         [self.day(offset).isoformat() for offset in (4, 3, 2, 1, 0)])
        self.assertEqual([item["total_cost_usd"] for item in trend], [0.15, 0.55, 0.40, 0.40, 0.08])
        self.assertEqual([item["request_count"] for item in trend], [3, 17, 2, 1, 2])

    def test_decimal_accumulation_is_exact_at_six_places(self) -> None:
        self.assertEqual(money(to_decimal("0.1") + to_decimal("0.2")), 0.3)
        self.assertEqual(money(to_decimal("0.000001") * 3), 0.000003)
        self.assertEqual(money(to_decimal("")), 0.0)
        self.assertEqual(money(to_decimal(None)), 0.0)
        self.assertEqual(money(to_decimal("not-a-number")), 0.0)
        self.assertEqual(money(to_decimal("  ")), 0.0)
        _status, body = self.summary("?days=30")
        rollup_day = [item for item in body["daily_trend"]
                      if item["date"] == self.day(3).isoformat()][0]
        self.assertEqual(rollup_day["total_cost_usd"], 0.55)  # 0.1 + 0.2 + 0.25
        self.assertEqual(body["by_app"][0]["total_cost_usd"], 1.1)  # 0.3 + 0.4 + 0.4

    def test_rollup_and_log_same_day_never_double_counted(self) -> None:
        _status, body = self.summary("?days=30")
        costs = {item["date"]: item["total_cost_usd"] for item in body["daily_trend"]}
        self.assertEqual(costs[self.day(3).isoformat()], 0.55)
        self.assertEqual(costs[self.day(4).isoformat()], 0.15)
        self.assertEqual(body["totals"]["range_usd"], 1.58)
        # The raw rows still exist and are still visible on the logs endpoint.
        _status, logs = self.logs("?limit=100")
        ids = {item["request_id"] for item in logs["items"]}
        self.assertIn("req_distractor_0", ids)
        self.assertIn("req_distractor_1", ids)

    def test_days_clamping_and_defaults(self) -> None:
        cases = {"0": 1, "-5": 1, "1": 1, "7": 7, "30": 30, "90": 90, "999": 90, "abc": 30, "": 30}
        for raw, expected in cases.items():
            status, body = self.summary(f"?days={raw}")
            self.assertEqual(status, 200, raw)
            self.assertEqual(body["days"], expected, raw)
        status, body = self.summary()
        self.assertEqual((status, body["days"]), (200, DEFAULT_DAYS))

    def test_days_one_limits_range_but_not_month(self) -> None:
        _status, body = self.summary("?days=1")
        self.assertEqual(body["totals"]["range_usd"], 0.08)
        self.assertEqual(body["totals"]["today_usd"], 0.08)
        month_start = self.today.replace(day=1)
        month_rows = [(day, row) for day, row in _rows(self.today, 30) if day >= month_start]
        expected_month = float(_sum(month_rows, 10).quantize(Decimal("0.000001")))
        self.assertEqual(body["totals"]["month_usd"], expected_month)
        self.assertEqual([item["date"] for item in body["daily_trend"]],
                         [self.today.isoformat()])

    # -- logs contract ---------------------------------------------------
    def test_logs_contract_order_and_fields(self) -> None:
        status, body = self.logs()
        self.assertEqual(status, 200)
        self.assertEqual(set(body), {"available", "reason", "items"})
        self.assertTrue(body["available"])
        items = body["items"]
        self.assertEqual(len(items), 7)
        for item in items:
            self.assertEqual(set(item), LOG_KEYS)
            self.assertIsInstance(item["created_at"], int)
        stamps = [item["created_at"] for item in items]
        self.assertEqual(stamps, sorted(stamps, reverse=True))
        newest = items[0]
        self.assertEqual(newest["request_id"], "req_5")
        self.assertEqual(newest["app_type"], "zcode")
        self.assertEqual(newest["provider_name"], "ZCode Provider")
        self.assertEqual(newest["status_code"], 200)
        self.assertEqual(newest["total_cost_usd"], 0.03)
        self.assertEqual(newest["data_source"], "zcode_session")
        expensive = [item for item in items if item["request_id"] == "req_4"][0]
        self.assertEqual(expensive["input_tokens"], 216)
        self.assertEqual(expensive["output_tokens"], 70705)
        self.assertEqual(expensive["cache_read_tokens"], 31093402)
        self.assertEqual(expensive["cache_creation_tokens"], 1094698)
        self.assertEqual(expensive["total_cost_usd"], 0.05)
        failed = [item for item in items if item["request_id"] == "req_7"][0]
        self.assertEqual(failed["status_code"], 500)
        unknown = [item for item in items if item["request_id"] == "req_8"][0]
        self.assertIsNone(unknown["provider_name"])
        self.assertEqual(unknown["total_cost_usd"], 0.0)
        self.assertEqual(unknown["input_tokens"], 2)

    def test_logs_limit_clamping_and_app_filter(self) -> None:
        cases = {"?limit=0": 1, "?limit=1": 1, "?limit=999": 7, "?limit=abc": 7, "": 7}
        for query, expected in cases.items():
            status, body = self.logs(query)
            self.assertEqual(status, 200, query)
            self.assertEqual(len(body["items"]), expected, query)
        self.assertEqual(DEFAULT_LIMIT, 50)
        status, body = self.logs("?app_type=opencode")
        self.assertEqual(status, 200)
        self.assertEqual({item["app_type"] for item in body["items"]}, {"opencode"})
        self.assertEqual(len(body["items"]), 3)
        status, body = self.logs("?app_type=")
        self.assertEqual((status, len(body["items"])), (200, 7))
        status, body = self.logs("?app_type=deep-seek_1")
        self.assertEqual((status, body["items"]), (200, []))

    def test_invalid_app_type_is_400(self) -> None:
        for raw in ("bad.value", "a" * 33, "drop%20table", "%27%20OR%201%3D1"):
            status, body = self.logs(f"?app_type={raw}")
            self.assertEqual(status, 400, raw)
            self.assertEqual(body["error"]["code"], "invalid_request")
            self.assertIn("message", body["error"])

    # -- availability degradation ---------------------------------------
    def test_missing_db_is_200_with_db_not_found(self) -> None:
        self.app.cc_switch_db_path = str(self.db_dir / "absent" / "cc-switch.db")
        status, body = self.summary("?days=7")
        self.assertEqual(status, 200)
        self.assertEqual(set(body), SUMMARY_KEYS)
        self.assertFalse(body["available"])
        self.assertEqual(body["reason"], "db_not_found")
        self.assertEqual(body["days"], 7)
        self.assertEqual(body["totals"], {key: 0 for key in TOTALS_KEYS})
        self.assertEqual((body["by_app"], body["by_model"], body["daily_trend"]), ([], [], []))
        status, logs = self.logs()
        self.assertEqual(status, 200)
        self.assertEqual(logs, {"available": False, "reason": "db_not_found", "items": []})

    def test_corrupt_db_is_200_with_db_unavailable(self) -> None:
        corrupt = self.db_dir / "corrupt.db"
        corrupt.write_bytes(b"definitely not a sqlite database" * 8)
        self.app.cc_switch_db_path = str(corrupt)
        status, body = self.summary()
        self.assertEqual(status, 200)
        self.assertEqual((body["available"], body["reason"]), (False, "db_unavailable"))
        self.assertEqual(body["totals"]["range_usd"], 0.0)
        status, logs = self.logs()
        self.assertEqual(status, 200)
        self.assertEqual((logs["available"], logs["reason"]), (False, "db_unavailable"))
        self.assertEqual(logs["items"], [])

    def test_sqlite_without_tables_is_200_with_db_unavailable(self) -> None:
        empty = self.db_dir / "empty.db"
        sqlite3.connect(str(empty)).close()
        self.app.cc_switch_db_path = str(empty)
        status, body = self.summary()
        self.assertEqual(status, 200)
        self.assertEqual((body["available"], body["reason"]), (False, "db_unavailable"))
        status, logs = self.logs()
        self.assertEqual((status, logs["reason"]), (200, "db_unavailable"))

    def test_directory_path_is_treated_as_missing(self) -> None:
        self.app.cc_switch_db_path = str(self.db_dir)
        status, body = self.summary()
        self.assertEqual((status, body["reason"]), (200, "db_not_found"))

    # -- auth and methods ------------------------------------------------
    def test_routes_require_bearer_token(self) -> None:
        for url in (SUMMARY_URL, LOGS_URL):
            status, body = self.request("GET", url)
            self.assertEqual(status, 401, url)
            self.assertEqual(body["error"]["code"], "unauthorized")
            status, _ = self.request("GET", url, token="wrong-token")
            self.assertEqual(status, 401, url)

    def test_non_get_method_is_405(self) -> None:
        for url in (SUMMARY_URL, LOGS_URL):
            status, body = self.auth("POST", url, {})
            self.assertEqual(status, 405, url)
            self.assertEqual(body["error"]["code"], "method_not_allowed")

    # -- leakage ---------------------------------------------------------
    def test_sentinel_never_leaks_and_sensitive_column_never_selected(self) -> None:
        payloads = []
        _status, summary = self.summary("?days=90")
        payloads.append(json.dumps(summary, ensure_ascii=False))
        _status, logs = self.logs("?limit=100")
        payloads.append(json.dumps(logs, ensure_ascii=False))
        payloads.append(json.dumps(build_summary(str(self.db_path), 90), ensure_ascii=False))
        payloads.append(json.dumps(build_logs(str(self.db_path), 100, "opencode"), ensure_ascii=False))
        for payload in payloads:
            self.assertNotIn(SENTINEL, payload)
            self.assertNotIn(SECRET_COLUMN, payload)
        for module in (cc_switch_usage, server_module):
            source = Path(module.__file__).read_text(encoding="utf-8")
            self.assertNotIn(SECRET_COLUMN, source, module.__name__)

    # -- path resolution -------------------------------------------------
    def test_db_path_resolution_precedence_and_tolerant_config(self) -> None:
        self.assertTrue(str(default_db_path()).endswith(".cc-switch/cc-switch.db")
                        or str(default_db_path()).endswith("cc-switch.db"))
        self.assertEqual(resolve_db_path(str(self.db_path)), self.db_path)

        home = self.db_dir / "bridge-home"
        home.mkdir()
        config = home / "config.json"
        config.write_text(json.dumps({"cc_switch_db_path": str(self.db_path)}), encoding="utf-8")
        self.assertEqual(read_config_option("cc_switch_db_path", home), str(self.db_path))
        self.assertEqual(resolve_db_path(None, home=home), self.db_path)
        # The existing strict validation of the same file is untouched.
        with self.assertRaises(ConfigError):
            load_workspaces(home)

        config.write_text("{ this is not json", encoding="utf-8")
        self.assertIsNone(read_config_option("cc_switch_db_path", home))
        self.assertEqual(resolve_db_path(None, home=home), default_db_path())

        config.write_text(json.dumps({"workspaces": []}), encoding="utf-8")
        self.assertIsNone(read_config_option("cc_switch_db_path", home))

        config.write_text(json.dumps({"cc_switch_db_path": 42}), encoding="utf-8")
        self.assertIsNone(read_config_option("cc_switch_db_path", home))

        config.unlink()
        self.assertIsNone(read_config_option("cc_switch_db_path", home))

    def test_explicit_path_beats_config_override(self) -> None:
        home = self.db_dir / "bridge-home-2"
        home.mkdir()
        (home / "config.json").write_text(
            json.dumps({"cc_switch_db_path": str(self.db_dir / "other.db")}), encoding="utf-8")
        self.assertEqual(resolve_db_path(str(self.db_path), home=home), self.db_path)
        self.assertEqual(resolve_db_path("", home=home), self.db_dir / "other.db")

    # -- direct module use ------------------------------------------------
    def test_builders_work_without_http(self) -> None:
        summary = build_summary(str(self.db_path), 3)
        self.assertTrue(summary["available"])
        self.assertEqual(summary["days"], 3)
        self.assertEqual(summary["totals"]["range_usd"], 0.88)  # 0.4 + 0.4 + 0.08
        logs = build_logs(str(self.db_path), 2)
        self.assertEqual([item["request_id"] for item in logs["items"]], ["req_5", "req_4"])
        codex_only = build_logs(str(self.db_path), 5, "codex")["items"]
        self.assertEqual([item["request_id"] for item in codex_only], ["req_distractor_1"])
        self.assertFalse(build_summary(str(self.db_dir / "nope.db"), 30)["available"])
        self.assertFalse(build_logs(str(self.db_dir / "nope.db"), 5)["available"])

    @unittest.skipIf(os.name == "nt" or (hasattr(os, "geteuid") and os.geteuid() == 0),
                     "POSIX non-root only")
    def test_readonly_file_mode_still_serves_data(self) -> None:
        copy_path = self.db_dir / "readonly.db"
        shutil.copyfile(self.db_path, copy_path)
        os.chmod(copy_path, 0o444)
        try:
            summary = build_summary(str(copy_path), 30)
            self.assertTrue(summary["available"])
            self.assertEqual(summary["totals"]["range_usd"], 1.58)
            self.assertEqual(len(build_logs(str(copy_path), 3)["items"]), 3)
        finally:
            os.chmod(copy_path, 0o644)

    def test_read_only_connection_leaves_db_untouched(self) -> None:
        before = (self.db_path.stat().st_size, self.db_path.stat().st_mtime_ns)
        digest_before = self.db_path.read_bytes()
        self.summary("?days=30")
        self.logs("?limit=10")
        self.assertEqual(digest_before, self.db_path.read_bytes())
        self.assertEqual(before, (self.db_path.stat().st_size, self.db_path.stat().st_mtime_ns))
