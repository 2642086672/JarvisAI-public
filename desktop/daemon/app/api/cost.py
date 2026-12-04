"""CC Switch cost endpoints (contract 2.3)."""
from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, Query, Request

from ..container import DesktopApp
from ..errors import BadRequest
from ..services.cc_switch import (
    build_logs,
    build_summary,
    build_sync_payload,
    resolve_db_path,
)

router = APIRouter(tags=["cost"])


def _desktop(request: Request) -> DesktopApp:
    return request.app.state.desktop


@router.get("/cost/summary")
def cost_summary(request: Request, days: int = Query(default=30)) -> Dict[str, Any]:
    app = _desktop(request)
    cfg = app.store.config
    return build_summary(
        resolve_db_path(cfg.cc_switch_db_path),
        days,
        budget_daily_usd=cfg.budget_daily_usd,
        budget_monthly_usd=cfg.budget_monthly_usd,
        usd_to_cny_rate=cfg.usd_to_cny_rate,
    )


@router.get("/cost/logs")
def cost_logs(
    request: Request,
    limit: int = Query(default=50),
    app_type: Optional[str] = Query(default=None),
    provider_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    app = _desktop(request)
    try:
        return build_logs(
            resolve_db_path(app.store.config.cc_switch_db_path), limit, app_type, provider_id
        )
    except ValueError as exc:
        raise BadRequest("invalid_request", str(exc)) from exc


@router.get("/cost/sync-payload")
def cost_sync_payload(request: Request, since_ts: int = Query(default=0)) -> Dict[str, Any]:
    app = _desktop(request)
    cfg = app.store.config
    payload = build_sync_payload(
        resolve_db_path(cfg.cc_switch_db_path), since_ts, device_id=cfg.node_id
    )
    payload["target_hub_url"] = cfg.linux_hub_url
    return payload


def _bridge_reason(reason: Optional[str]) -> Optional[str]:
    if not reason:
        return None
    return "db_not_found" if "不存在" in str(reason) else "db_unavailable"


@router.get("/bridge/usage/cc-switch/summary")
def bridge_cc_switch_summary(request: Request, days: int = Query(default=30)) -> Dict[str, Any]:
    """Read-only compatibility alias for mobile ``PcBridgeClient.getCcSwitchSummary``."""
    summary = cost_summary(request, days=days)
    totals = summary.get("totals") or {}
    budget = summary.get("budget") or {}
    return {
        "available": bool(summary.get("available")),
        "reason": None if summary.get("available") else _bridge_reason(summary.get("reason")),
        "days": int(summary.get("days") or 30),
        "currency": "USD",
        "as_of": summary.get("generated_at"),
        "totals": {
            "today_usd": float(budget.get("today_cost_usd") or 0.0),
            "month_usd": float(budget.get("month_cost_usd") or 0.0),
            "range_usd": float(totals.get("total_cost_usd") or 0.0),
            "request_count": int(totals.get("request_count") or 0),
            "input_tokens": int(totals.get("input_tokens") or 0),
            "output_tokens": int(totals.get("output_tokens") or 0),
            "cache_read_tokens": int(totals.get("cache_read_tokens") or 0),
            "cache_creation_tokens": int(totals.get("cache_creation_tokens") or 0),
        },
        "by_app": [
            {
                "app_type": item.get("app_type", ""),
                "request_count": int(item.get("request_count") or 0),
                "total_cost_usd": float(item.get("cost_usd") or 0.0),
                "input_tokens": 0,
                "output_tokens": 0,
                "cache_read_tokens": 0,
                "cache_creation_tokens": 0,
            }
            for item in (summary.get("by_app") or [])
        ],
        "by_model": [
            {
                "model": item.get("model", ""),
                "provider_name": item.get("provider_id", ""),
                "request_count": int(item.get("request_count") or 0),
                "total_cost_usd": float(item.get("cost_usd") or 0.0),
            }
            for item in (summary.get("by_model") or [])
        ],
        "daily_trend": [
            {
                "date": item.get("date", ""),
                "request_count": int(item.get("request_count") or 0),
                "total_cost_usd": float(item.get("cost_usd") or 0.0),
            }
            for item in (summary.get("daily_trend") or [])
        ],
    }


@router.get("/bridge/usage/cc-switch/logs")
def bridge_cc_switch_logs(
    request: Request,
    limit: int = Query(default=50),
    app_type: Optional[str] = Query(default=None),
    provider_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    """Read-only compatibility alias for mobile ``PcBridgeClient.getCcSwitchLogs``."""
    result = cost_logs(request, limit=limit, app_type=app_type, provider_id=provider_id)
    if not result.get("available"):
        return {
            "available": False,
            "reason": _bridge_reason(result.get("reason")),
            "items": [],
        }
    return {
        "available": True,
        "reason": None,
        "items": [
            {
                "request_id": item.get("request_id", ""),
                "created_at": int(item.get("created_at_ts") or 0),
                "app_type": item.get("app_type", ""),
                "provider_name": item.get("provider_name", ""),
                "model": item.get("model", ""),
                "status_code": item.get("status_code"),
                "input_tokens": int(item.get("input_tokens") or 0),
                "output_tokens": int(item.get("output_tokens") or 0),
                "cache_read_tokens": int(item.get("cache_read_tokens") or 0),
                "cache_creation_tokens": int(item.get("cache_creation_tokens") or 0),
                "total_cost_usd": float(item.get("total_cost_usd") or 0.0),
                "data_source": "cc_switch",
            }
            for item in (result.get("logs") or [])
        ],
    }


__all__ = ["router"]
