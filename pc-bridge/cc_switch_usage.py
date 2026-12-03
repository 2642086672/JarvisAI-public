"""Read-only CC Switch usage aggregation for the PC bridge (COST-CCSWITCH-01).

Standard library only. The CC Switch database is always opened through the
``mode=ro`` URI flag, queried, and closed in a ``finally`` block, so this module
never creates, migrates or writes a table and never holds a write lock.

Two data sources exist in ``cc-switch.db`` and they must never be summed
together for the same calendar day:

* ``usage_daily_rollups`` — one pre-aggregated row per (date, app_type,
  provider, model, …), including the day it covers.
* ``proxy_request_logs`` — one raw row per proxied request, used only for days
  that the rollups have not covered yet.

Deduplication rule: ``cutoff = MAX(usage_daily_rollups.date)``. Local dates
``<= cutoff`` are served from the rollups only; local dates ``> cutoff`` are
served from the raw logs only. With no rollups at all the cutoff is ``None``
and every day comes from the logs.

Money is parsed and accumulated with :class:`decimal.Decimal` and quantized to
six decimals on the way out. Only ``providers(id, app_type, name)`` is read from
the provider table; no credential column is ever selected, logged or returned.
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
from contextlib import contextmanager
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path, PurePath
from typing import Any, Iterator
from urllib.parse import quote

from config import bridge_home

CONFIG_KEY = "cc_switch_db_path"
DB_DIR = ".cc-switch"
DB_NAME = "cc-switch.db"

DEFAULT_DAYS = 30
MIN_DAYS = 1
MAX_DAYS = 90
DEFAULT_LIMIT = 50
MIN_LIMIT = 1
MAX_LIMIT = 100

APP_TYPE_RE = re.compile(r"^[a-zA-Z0-9_-]{1,32}$")
MONEY_QUANT = Decimal("0.000001")
ZERO = Decimal("0")
CONNECT_TIMEOUT = 2.0

ROLLUP_TABLE = "usage_daily_rollups"
LOG_TABLE = "proxy_request_logs"
PROVIDER_TABLE = "providers"
REQUIRED_TABLES = (ROLLUP_TABLE, LOG_TABLE)


class UsageUnavailable(Exception):
    """The database exists but cannot serve the expected schema."""


# --------------------------------------------------------------------------
# path resolution
# --------------------------------------------------------------------------


def default_db_path() -> Path:
    """Location of the CC Switch database for the current OS."""
    if os.name == "nt":
        profile = os.environ.get("USERPROFILE")
        root = Path(profile) if profile else Path.home()
    else:
        root = Path.home()
    return root / DB_DIR / DB_NAME


def read_config_option(key: str = CONFIG_KEY, home: str | os.PathLike | None = None) -> str | None:
    """Loose reader for ``<bridge home>/config.json``.

    Deliberately tolerant: a missing file, invalid JSON, a non-object payload or
    a non-string value all yield ``None`` instead of raising, so a config.json
    that only carries ``cc_switch_db_path`` cannot break other commands.
    """
    try:
        base = bridge_home(str(home) if home is not None else None)
        raw = (base / "config.json").read_text(encoding="utf-8")
        data = json.loads(raw)
    except (OSError, ValueError, UnicodeError):
        return None
    if not isinstance(data, dict):
        return None
    value = data.get(key)
    if not isinstance(value, str):
        return None
    text = value.strip()
    return text or None


def resolve_db_path(db_path: str | os.PathLike | None = None,
                    home: str | os.PathLike | None = None) -> Path:
    """Explicit path > ``config.json`` override > OS default."""
    if isinstance(db_path, (str, os.PathLike)):
        text = os.fspath(db_path).strip()
        if text:
            return Path(text).expanduser()
    configured = read_config_option(CONFIG_KEY, home)
    if configured:
        return Path(configured).expanduser()
    return default_db_path()


# --------------------------------------------------------------------------
# small numeric helpers
# --------------------------------------------------------------------------


def to_decimal(value: Any) -> Decimal:
    """Parse a TEXT/NUMERIC money column; anything unusable becomes ``0``."""
    if value is None:
        return ZERO
    if isinstance(value, Decimal):
        return value if value.is_finite() else ZERO
    if isinstance(value, bool):
        return Decimal(int(value))
    if isinstance(value, int):
        return Decimal(value)
    if isinstance(value, float):
        if value != value or value in (float("inf"), float("-inf")):
            return ZERO
        return Decimal(repr(value))
    text = str(value).strip()
    if not text:
        return ZERO
    try:
        parsed = Decimal(text)
    except (InvalidOperation, ValueError):
        return ZERO
    return parsed if parsed.is_finite() else ZERO


def money(value: Decimal) -> float:
    """Quantize to 6 decimals and expose a JSON-safe float."""
    try:
        quantized = value.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    except (ArithmeticError, ValueError):
        return 0.0
    if not quantized.is_finite():
        return 0.0
    result = float(quantized)
    if result != result or result in (float("inf"), float("-inf")):
        return 0.0
    return result


def _to_int(value: Any) -> int:
    if value is None or isinstance(value, bool):
        return 0 if value is None else int(value)
    try:
        return int(value)
    except (TypeError, ValueError):
        return 0


def _clamp_int(value: Any, default: int, low: int, high: int) -> int:
    if isinstance(value, bool):
        return default
    if isinstance(value, int):
        number = value
    else:
        try:
            number = int(str(value).strip(), 10)
        except (TypeError, ValueError):
            return default
    return max(low, min(high, number))


def clamp_days(value: Any) -> int:
    return _clamp_int(value, DEFAULT_DAYS, MIN_DAYS, MAX_DAYS)


def clamp_limit(value: Any) -> int:
    return _clamp_int(value, DEFAULT_LIMIT, MIN_LIMIT, MAX_LIMIT)


def normalize_app_type(value: Any) -> str | None:
    """Whitelist an ``app_type`` filter; ``ValueError`` means HTTP 400."""
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError("app_type 必须为字符串")
    text = value.strip()
    if not text:
        return None
    if not APP_TYPE_RE.match(text):
        raise ValueError("app_type 非法（仅允许字母、数字、_ 与 -，最长 32）")
    return text


# --------------------------------------------------------------------------
# local calendar helpers
# --------------------------------------------------------------------------


def local_today() -> date:
    return datetime.now().date()


def _local_day(epoch: int) -> date | None:
    try:
        return datetime.fromtimestamp(epoch).date()
    except (OverflowError, OSError, ValueError):
        return None


def _day_start_epoch(day: date) -> int:
    return int(datetime.combine(day, time.min).timestamp())


def _parse_iso_date(value: Any) -> date | None:
    if not isinstance(value, str):
        return None
    text = value.strip()
    if len(text) < 10:
        return None
    try:
        return date.fromisoformat(text[:10])
    except ValueError:
        return None


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


# --------------------------------------------------------------------------
# read-only connection
# --------------------------------------------------------------------------


def _db_uri(path: Path) -> str:
    """``file:`` URI with percent-encoding so ``?``, ``#`` and spaces stay safe."""
    absolute = path if path.is_absolute() else Path(os.path.abspath(str(path)))
    return "file:" + quote(PurePath(absolute).as_posix(), safe="/:") + "?mode=ro"


@contextmanager
def readonly_connection(path: Path) -> Iterator[sqlite3.Connection]:
    connection = sqlite3.connect(_db_uri(path), uri=True, timeout=CONNECT_TIMEOUT)
    try:
        connection.row_factory = sqlite3.Row
        yield connection
    finally:
        connection.close()


# --------------------------------------------------------------------------
# aggregation primitives
# --------------------------------------------------------------------------


class _Bucket:
    __slots__ = ("request_count", "input_tokens", "output_tokens",
                 "cache_read_tokens", "cache_creation_tokens", "cost")

    def __init__(self) -> None:
        self.request_count = 0
        self.input_tokens = 0
        self.output_tokens = 0
        self.cache_read_tokens = 0
        self.cache_creation_tokens = 0
        self.cost = ZERO

    def add(self, request_count: int, input_tokens: int, output_tokens: int,
            cache_read_tokens: int, cache_creation_tokens: int, cost: Decimal) -> None:
        self.request_count += request_count
        self.input_tokens += input_tokens
        self.output_tokens += output_tokens
        self.cache_read_tokens += cache_read_tokens
        self.cache_creation_tokens += cache_creation_tokens
        self.cost += cost

    def tokens(self) -> tuple[int, int, int, int]:
        return (self.input_tokens, self.output_tokens,
                self.cache_read_tokens, self.cache_creation_tokens)


_Key = tuple  # (day, app_type, provider_id, model)


def _ensure_schema(connection: sqlite3.Connection) -> None:
    names = {row[0] for row in connection.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table'")}
    if any(table not in names for table in REQUIRED_TABLES):
        raise UsageUnavailable("required tables are missing")


def _rollup_cutoff(connection: sqlite3.Connection) -> date | None:
    row = connection.execute(f"SELECT MAX(date) FROM {ROLLUP_TABLE}").fetchone()
    return _parse_iso_date(row[0]) if row is not None else None


def _provider_names(connection: sqlite3.Connection) -> tuple[dict[str, str], dict[tuple[str, str], str]]:
    """Resolve readable provider names; the provider table is optional here."""
    by_id: dict[str, str] = {}
    by_pair: dict[tuple[str, str], str] = {}
    try:
        rows = connection.execute(f"SELECT id, app_type, name FROM {PROVIDER_TABLE}").fetchall()
    except sqlite3.Error:
        return by_id, by_pair
    for row in rows:
        provider_id = row[0] if row[0] is None else str(row[0])
        app_type = row[1] if row[1] is None else str(row[1])
        name = row[2] if row[2] is None else str(row[2])
        if provider_id is None or not name:
            continue
        if provider_id not in by_id or name < by_id[provider_id]:
            by_id[provider_id] = name
        pair = (provider_id, app_type)
        if pair not in by_pair or name < by_pair[pair]:
            by_pair[pair] = name
    return by_id, by_pair


def _lookup_provider(by_id: dict[str, str], by_pair: dict[tuple[str, str], str],
                     provider_id: str | None, app_type: str | None) -> str | None:
    if provider_id is None:
        return None
    exact = by_pair.get((provider_id, app_type or ""))
    if exact is not None:
        return exact
    return by_id.get(provider_id)


def _accumulate(buckets: dict[_Key, _Bucket], day: date, app_type: Any, provider_id: Any,
                model: Any, request_count: int, input_tokens: int, output_tokens: int,
                cache_read_tokens: int, cache_creation_tokens: int, cost: Decimal) -> None:
    key = (day,
           "" if app_type is None else str(app_type),
           "" if provider_id is None else str(provider_id),
           "" if model is None else str(model))
    bucket = buckets.get(key)
    if bucket is None:
        bucket = _Bucket()
        buckets[key] = bucket
    bucket.add(request_count, input_tokens, output_tokens,
               cache_read_tokens, cache_creation_tokens, cost)


def _add_rollups(connection: sqlite3.Connection, buckets: dict[_Key, _Bucket],
                 start: date, end: date) -> None:
    sql = (
        f"SELECT date, app_type, provider_id, model, request_count, input_tokens,"
        f" output_tokens, cache_read_tokens, cache_creation_tokens, total_cost_usd"
        f" FROM {ROLLUP_TABLE} WHERE date >= ? AND date <= ?"
    )
    cursor = connection.execute(sql, (start.isoformat(), end.isoformat()))
    for row in cursor:
        day = _parse_iso_date(row[0])
        if day is None:
            continue
        _accumulate(
            buckets, day, row[1], row[2], row[3],
            _to_int(row[4]), _to_int(row[5]), _to_int(row[6]),
            _to_int(row[7]), _to_int(row[8]), to_decimal(row[9]),
        )


def _add_logs(connection: sqlite3.Connection, buckets: dict[_Key, _Bucket],
              start: date, end: date) -> None:
    sql = (
        f"SELECT created_at, app_type, provider_id, model, input_tokens, output_tokens,"
        f" cache_read_tokens, cache_creation_tokens, total_cost_usd"
        f" FROM {LOG_TABLE} WHERE created_at >= ? AND created_at < ?"
    )
    lower = _day_start_epoch(start)
    upper = _day_start_epoch(end + timedelta(days=1))
    cursor = connection.execute(sql, (lower, upper))
    for row in cursor:
        epoch = _to_int(row[0])
        day = _local_day(epoch)
        if day is None:
            continue
        _accumulate(
            buckets, day, row[1], row[2], row[3],
            1, _to_int(row[4]), _to_int(row[5]), _to_int(row[6]), _to_int(row[7]),
            to_decimal(row[8]),
        )


def _collect(connection: sqlite3.Connection, today: date, days: int
             ) -> dict[_Key, _Bucket]:
    """All buckets for ``[min(window start, month start), today]``."""
    window_start = today - timedelta(days=days - 1)
    month_start = today.replace(day=1)
    fetch_start = min(window_start, month_start)
    cutoff = _rollup_cutoff(connection)
    buckets: dict[_Key, _Bucket] = {}
    if cutoff is not None:
        rollup_end = min(today, cutoff)
        if rollup_end >= fetch_start:
            _add_rollups(connection, buckets, fetch_start, rollup_end)
        log_start = max(fetch_start, cutoff + timedelta(days=1))
    else:
        log_start = fetch_start
    if log_start <= today:
        _add_logs(connection, buckets, log_start, today)
    return buckets


# --------------------------------------------------------------------------
# public builders
# --------------------------------------------------------------------------


def _empty_summary(days: int, as_of: str, available: bool = True,
                   reason: str | None = None) -> dict:
    return {
        "available": available,
        "reason": reason,
        "days": days,
        "currency": "USD",
        "as_of": as_of,
        "totals": {
            "today_usd": 0.0,
            "month_usd": 0.0,
            "range_usd": 0.0,
            "request_count": 0,
            "input_tokens": 0,
            "output_tokens": 0,
            "cache_read_tokens": 0,
            "cache_creation_tokens": 0,
        },
        "by_app": [],
        "by_model": [],
        "daily_trend": [],
    }


def build_summary(db_path: str | os.PathLike | None = None, days: Any = DEFAULT_DAYS) -> dict:
    """Aggregate CC Switch usage. Never raises for a missing/unreadable database."""
    days = clamp_days(days)
    as_of = utc_now_iso()
    today = local_today()
    path = resolve_db_path(db_path)
    try:
        exists = path.is_file()
    except OSError:
        exists = False
    if not exists:
        return _empty_summary(days, as_of, available=False, reason="db_not_found")

    by_id: dict[str, str] = {}
    by_pair: dict[tuple[str, str], str] = {}
    try:
        with readonly_connection(path) as connection:
            _ensure_schema(connection)
            by_id, by_pair = _provider_names(connection)
            buckets = _collect(connection, today, days)
    except (sqlite3.Error, OSError, ValueError, ArithmeticError, UsageUnavailable):
        return _empty_summary(days, as_of, available=False, reason="db_unavailable")

    window_start = today - timedelta(days=days - 1)
    month_start = today.replace(day=1)

    day_costs: dict[date, Decimal] = {}
    day_counts: dict[date, int] = {}
    for (day, _app, _provider, _model), bucket in buckets.items():
        if day > today:
            continue
        day_costs[day] = day_costs.get(day, ZERO) + bucket.cost
        day_counts[day] = day_counts.get(day, 0) + bucket.request_count

    totals = _empty_summary(days, as_of)["totals"]
    totals["today_usd"] = money(day_costs.get(today, ZERO))
    totals["month_usd"] = money(sum(
        (cost for day, cost in day_costs.items() if month_start <= day <= today), ZERO))
    totals["range_usd"] = money(sum(
        (cost for day, cost in day_costs.items() if window_start <= day <= today), ZERO))

    by_app: dict[str, _Bucket] = {}
    by_model: dict[str, _Bucket] = {}
    model_providers: dict[str, dict[str, Decimal]] = {}
    trend: dict[date, list] = {}

    for (day, app_type, provider_id, model), bucket in buckets.items():
        if not (window_start <= day <= today):
            continue
        totals["request_count"] += bucket.request_count
        totals["input_tokens"] += bucket.input_tokens
        totals["output_tokens"] += bucket.output_tokens
        totals["cache_read_tokens"] += bucket.cache_read_tokens
        totals["cache_creation_tokens"] += bucket.cache_creation_tokens

        app_bucket = by_app.get(app_type)
        if app_bucket is None:
            app_bucket = by_app[app_type] = _Bucket()
        app_bucket.add(bucket.request_count, *bucket.tokens(), bucket.cost)

        model_bucket = by_model.get(model)
        if model_bucket is None:
            model_bucket = by_model[model] = _Bucket()
        model_bucket.add(bucket.request_count, *bucket.tokens(), bucket.cost)
        providers_for_model = model_providers.setdefault(model, {})
        providers_for_model[provider_id] = providers_for_model.get(provider_id, ZERO) + bucket.cost

        entry = trend.get(day)
        if entry is None:
            entry = trend[day] = [0, ZERO]
        entry[0] += bucket.request_count
        entry[1] += bucket.cost

    by_app_items = [
        {
            "app_type": app_type,
            "request_count": bucket.request_count,
            "total_cost_usd": money(bucket.cost),
            "input_tokens": bucket.input_tokens,
            "output_tokens": bucket.output_tokens,
            "cache_read_tokens": bucket.cache_read_tokens,
            "cache_creation_tokens": bucket.cache_creation_tokens,
        }
        for app_type, bucket in by_app.items()
    ]
    by_app_items.sort(key=lambda item: (-item["total_cost_usd"], item["app_type"]))

    by_model_items = []
    for model, bucket in by_model.items():
        provider_id = _dominant_provider(model_providers.get(model, {}))
        by_model_items.append({
            "model": model,
            "provider_name": _lookup_provider(by_id, by_pair, provider_id, None),
            "request_count": bucket.request_count,
            "total_cost_usd": money(bucket.cost),
        })
    by_model_items.sort(key=lambda item: (-item["total_cost_usd"], item["model"]))

    daily_trend = [
        {
            "date": day.isoformat(),
            "request_count": trend[day][0],
            "total_cost_usd": money(trend[day][1]),
        }
        for day in sorted(trend)
    ]

    return {
        "available": True,
        "reason": None,
        "days": days,
        "currency": "USD",
        "as_of": as_of,
        "totals": totals,
        "by_app": by_app_items,
        "by_model": by_model_items,
        "daily_trend": daily_trend,
    }


def _dominant_provider(costs: dict[str, Decimal]) -> str | None:
    """Highest-cost provider of a model; deterministic tie-break by id."""
    best: str | None = None
    best_cost: Decimal | None = None
    for provider_id, cost in costs.items():
        if best is None or best_cost is None or cost > best_cost or (
                cost == best_cost and provider_id < best):
            best, best_cost = provider_id, cost
    return best


def _empty_logs(reason: str | None, available: bool = False) -> dict:
    return {"available": available, "reason": reason, "items": []}


def build_logs(db_path: str | os.PathLike | None = None, limit: Any = DEFAULT_LIMIT,
               app_type: Any = None) -> dict:
    """Most recent raw request logs, newest first. Read-only and failure tolerant."""
    limit = clamp_limit(limit)
    app_filter = normalize_app_type(app_type)
    path = resolve_db_path(db_path)
    try:
        exists = path.is_file()
    except OSError:
        exists = False
    if not exists:
        return _empty_logs("db_not_found")

    by_id: dict[str, str] = {}
    by_pair: dict[tuple[str, str], str] = {}
    try:
        with readonly_connection(path) as connection:
            _ensure_schema(connection)
            by_id, by_pair = _provider_names(connection)
            sql = (
                f"SELECT request_id, created_at, app_type, provider_id, model, status_code,"
                f" input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens,"
                f" total_cost_usd, data_source FROM {LOG_TABLE}"
            )
            params: list[Any] = []
            if app_filter is not None:
                sql += " WHERE app_type = ?"
                params.append(app_filter)
            sql += " ORDER BY created_at DESC, request_id ASC LIMIT ?"
            params.append(limit)
            rows = connection.execute(sql, params).fetchall()
    except (sqlite3.Error, OSError, ValueError, ArithmeticError, UsageUnavailable):
        return _empty_logs("db_unavailable")

    items = []
    for row in rows:
        app_value = row[2] if row[2] is None else str(row[2])
        provider_id = row[3] if row[3] is None else str(row[3])
        items.append({
            "request_id": "" if row[0] is None else str(row[0]),
            "created_at": _to_int(row[1]),
            "app_type": app_value,
            "provider_name": _lookup_provider(by_id, by_pair, provider_id, app_value),
            "model": "" if row[4] is None else str(row[4]),
            "status_code": None if row[5] is None else _to_int(row[5]),
            "input_tokens": _to_int(row[6]),
            "output_tokens": _to_int(row[7]),
            "cache_read_tokens": _to_int(row[8]),
            "cache_creation_tokens": _to_int(row[9]),
            "total_cost_usd": money(to_decimal(row[10])),
            "data_source": None if row[11] is None else str(row[11]),
        })
    return {"available": True, "reason": None, "items": items}
