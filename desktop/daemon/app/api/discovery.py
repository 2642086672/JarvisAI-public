"""LAN discovery + desktop-initiated pairing endpoints (module C).

Public (no bearer) — these are what a phone that has *never* paired can reach:

    GET  /api/v1/discovery/beacon          the /24 sweep's probe
    POST /api/v1/discovery/announce        register + receive a watch token
    GET  /api/v1/discovery/events          long-poll for a pushed challenge
    POST /api/v1/pairing/respond           answer that challenge

Watch-token (not console bearer) — the phone's own channel:

    POST /api/v1/discovery/leave           drop presence (开关关掉)

Console bearer — the operator's own console:

    GET    /api/v1/discovery/devices       phones seen on the LAN
    POST   /api/v1/discovery/pair          click 「配对连接」: mint a 6-digit code
    GET    /api/v1/discovery/pair/{id}     poll the decision
    DELETE /api/v1/discovery/pair/{id}     cancel a pending challenge
    GET    /api/v1/discovery/paired        paired phones + live status
    DELETE /api/v1/discovery/paired/{id}   revoke one phone's credential

Nothing here ever returns a plaintext credential except the single
``/pairing/respond`` body that belongs to the phone that just answered. The
beacon in particular returns no secret at all: its whole job is "yes, JarvisAI
lives here".
"""
from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, Query, Request

from .. import __version__
from ..container import DesktopApp
from ..errors import BadRequest, NotFound
from ..services.devices import DeviceError
from ..services.discovery import (
    CHALLENGE_TTL_SECONDS,
    DiscoveryError,
    PRESENCE_TTL_SECONDS,
)
from ..sysinfo import platform_label, platform_name

router = APIRouter(tags=["discovery"])
public_router = APIRouter(tags=["discovery"])

#: Advertised so the phone knows it is talking to a v2 daemon before announcing.
BEACON_VERSION = 2
MAX_NAME = 80
MAX_TEXT = 128


def _desktop(request: Request) -> DesktopApp:
    return request.app.state.desktop


def _client_ip(request: Request) -> str:
    client = getattr(request, "client", None)
    return str(getattr(client, "host", "") or "")[:64]


def _clean(value: Any, field: str, limit: int = MAX_TEXT, required: bool = False) -> str:
    text = str(value or "").strip()
    if required and not text:
        raise BadRequest("invalid_request", f"{field} 不能为空")
    if len(text) > limit:
        raise BadRequest("invalid_request", f"{field} 过长")
    if "\x00" in text:
        raise BadRequest("invalid_request", f"{field} 含非法字符")
    return text


def _raise(exc: DiscoveryError) -> None:
    from ..errors import ApiError

    raise ApiError(exc.status, exc.code, exc.message) from exc


def _lan_reachable(app: DesktopApp) -> bool:
    """Whether a phone on the same Wi-Fi could actually connect."""
    return app.config.listen_host not in ("127.0.0.1", "localhost", "::1")


# ----------------------------------------------------------------------- public
@public_router.get("/discovery/beacon")
def get_beacon(request: Request) -> Dict[str, Any]:
    """What a phone's ``/24`` sweep probes. No secret, no token, no state change.

    It deliberately does **not** include the console URL or any token: a beacon is
    reachable by every device on the LAN, so it may only announce identity and
    capabilities. Everything actionable needs ``announce`` (which hands the caller
    a private watch channel) or a bearer token.
    """
    app = _desktop(request)
    config = app.config
    return {
        "service": "jarvisai-desktop",
        "beacon_version": BEACON_VERSION,
        "protocol": "v2",
        "version": __version__,
        "device_name": config.device_name,
        "node_id": config.node_id,
        "platform": platform_name(),
        "platform_label": platform_label(),
        "listen_port": int(config.listen_port),
        "lan_enabled": _lan_reachable(app),
        "discovery": {
            "announce": "/api/v1/discovery/announce",
            "events": "/api/v1/discovery/events",
            "respond": "/api/v1/pairing/respond",
        },
        "pairing": {
            "mode": "desktop_initiated",
            "challenge_ttl": CHALLENGE_TTL_SECONDS,
            "presence_ttl": PRESENCE_TTL_SECONDS,
        },
        "features": ["jme", "remote_projects", "agent_chat", "cost"],
    }


@public_router.post("/discovery/announce")
def post_announce(request: Request, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """A phone reports itself; it gets back a private long-poll channel."""
    app = _desktop(request)
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    unknown = set(body) - {"phone_id", "device_name", "os", "app_version"}
    if unknown:
        raise BadRequest("invalid_request", f"不支持字段: {sorted(unknown)}")
    phone_id = _clean(body.get("phone_id"), "phone_id", 128, required=True)
    device_name = _clean(body.get("device_name"), "device_name", MAX_NAME)
    os_name = _clean(body.get("os"), "os", 40)
    app_version = _clean(body.get("app_version"), "app_version", 40)
    try:
        result = app.discovery.announce(
            phone_id=phone_id,
            device_name=device_name or "JarvisAI Mobile",
            os_name=os_name,
            app_version=app_version,
            ip=_client_ip(request),
        )
    except DiscoveryError as exc:
        _raise(exc)
    result["device_name"] = app.config.device_name
    result["platform"] = platform_name()
    result["platform_label"] = platform_label()
    result["manual_ip_hint"] = not _lan_reachable(app)
    return result


@public_router.get("/discovery/events")
def get_events(
    request: Request,
    phone_id: str = Query(..., max_length=128),
    watch_token: str = Query(..., max_length=256),
    since: int = Query(default=0),
    timeout: float = Query(default=20.0),
) -> Dict[str, Any]:
    """Long-poll channel: presence refresh plus any pushed pairing challenge.

    Polling (not SSE) on purpose: the phone is an Expo Go client whose ``fetch``
    cannot reliably hold an SSE stream in the background, and a 20 s poll survives
    Wi-Fi sleep/wake without a reconnect storm.
    """
    app = _desktop(request)
    try:
        return app.discovery.poll(
            phone_id=phone_id,
            watch_token=watch_token,
            since=since,
            timeout_seconds=timeout,
        )
    except DiscoveryError as exc:
        _raise(exc)


@public_router.post("/discovery/leave")
def post_leave(request: Request, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """The phone turned its switch off: stop counting it as online."""
    app = _desktop(request)
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    unknown = set(body) - {"phone_id", "watch_token"}
    if unknown:
        raise BadRequest("invalid_request", f"不支持字段: {sorted(unknown)}")
    phone_id = _clean(body.get("phone_id"), "phone_id", 128, required=True)
    watch_token = _clean(body.get("watch_token"), "watch_token", 256, required=True)
    try:
        # Leaving requires the watch token: otherwise anyone on the LAN could make
        # the operator's own phone disappear from the device list.
        return app.discovery.leave(phone_id=phone_id, watch_token=watch_token)
    except DiscoveryError as exc:
        _raise(exc)


@public_router.post("/pairing/respond")
def post_pairing_respond(request: Request, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """The phone answered the challenge the operator raised on the desktop."""
    app = _desktop(request)
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    unknown = set(body) - {"phone_id", "watch_token", "pair_id", "code", "decision", "os"}
    if unknown:
        raise BadRequest("invalid_request", f"不支持字段: {sorted(unknown)}")
    phone_id = _clean(body.get("phone_id"), "phone_id", 128, required=True)
    watch_token = _clean(body.get("watch_token"), "watch_token", 256, required=True)
    pair_id = _clean(body.get("pair_id"), "pair_id", 64, required=True)
    decision = _clean(body.get("decision"), "decision", 16, required=True)
    code = _clean(body.get("code"), "code", 16)
    os_name = _clean(body.get("os"), "os", 40)

    def mint(phone: str, name: str, os_value: str) -> Dict[str, Any]:
        try:
            return app.devices.pair(phone_id=phone, name=name, os_name=os_value or os_name)
        except DeviceError as exc:  # pragma: no cover - defensive
            from ..errors import ApiError

            raise ApiError(exc.status, exc.code, exc.message) from exc

    try:
        return app.discovery.respond(
            phone_id=phone_id,
            watch_token=watch_token,
            pair_id=pair_id,
            code=code,
            decision=decision,
            mint_token=mint,
            os_name=os_name,
        )
    except DiscoveryError as exc:
        _raise(exc)


# ---------------------------------------------------------------------- console
@router.get("/discovery/devices")
def get_discovery_devices(request: Request) -> Dict[str, Any]:
    """Phones currently visible on the LAN, newest activity first."""
    app = _desktop(request)
    snapshot = app.discovery.snapshot()
    paired = app.devices.list_devices()
    by_phone = {item["phone_id"]: item for item in paired["devices"] if not item["revoked"]}
    for phone in snapshot["phones"]:
        device = by_phone.get(phone["phone_id"])
        phone["paired"] = device is not None
        phone["device_id"] = device["device_id"] if device else None
    return {
        "phones": snapshot["phones"],
        "pending_challenges": snapshot["pending_challenges"],
        "paired_count": paired["active_count"],
        "presence_ttl": snapshot["presence_ttl"],
        "challenge_ttl": snapshot["challenge_ttl"],
        "device_name": app.config.device_name,
        "platform": platform_name(),
        "platform_label": platform_label(),
        "lan_enabled": _lan_reachable(app),
    }


@router.post("/discovery/pair")
def post_start_pairing(request: Request, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Operator pressed 「配对连接」: mint a 6-digit code and push it to the phone."""
    app = _desktop(request)
    body = payload or {}
    if not isinstance(body, dict):
        raise BadRequest("invalid_request", "请求体必须是 JSON 对象")
    unknown = set(body) - {"phone_id"}
    if unknown:
        raise BadRequest("invalid_request", f"不支持字段: {sorted(unknown)}")
    phone_id = _clean(body.get("phone_id"), "phone_id", 128, required=True)
    try:
        challenge = app.discovery.start_pairing(phone_id=phone_id)
    except DiscoveryError as exc:
        _raise(exc)
    # The code is shown on the desktop *and* pushed to the phone; the operator
    # compares the two screens. Returning it here is the "desktop" half of that.
    challenge["device_name"] = app.config.device_name
    challenge["platform"] = platform_name()
    challenge["platform_label"] = platform_label()
    return challenge


@router.get("/discovery/pair/{pair_id}")
def get_pairing_challenge(request: Request, pair_id: str) -> Dict[str, Any]:
    app = _desktop(request)
    try:
        return app.discovery.challenge_status(pair_id)
    except DiscoveryError as exc:
        _raise(exc)


@router.delete("/discovery/pair/{pair_id}")
def delete_pairing_challenge(request: Request, pair_id: str) -> Dict[str, Any]:
    app = _desktop(request)
    if not app.discovery.cancel_pairing(pair_id):
        raise NotFound("pairing_not_found", "配对请求不存在或已失效")
    return {"cancelled": True, "pair_id": pair_id}


@router.get("/discovery/paired")
def get_paired_devices(request: Request) -> Dict[str, Any]:
    app = _desktop(request)
    listed = app.devices.list_devices()
    presence = {item["phone_id"]: item for item in app.discovery.list_phones()["phones"]}
    for device in listed["devices"]:
        seen = presence.get(device["phone_id"])
        device["online"] = bool(seen and seen["online"] and not device["revoked"])
        device["last_seen_at"] = seen["last_seen"] if seen else device["last_seen_at"]
    return listed


@router.delete("/discovery/paired/{device_id}")
def delete_paired_device(request: Request, device_id: str) -> Dict[str, Any]:
    app = _desktop(request)
    if not app.devices.revoke(device_id):
        raise NotFound("device_not_found", "该设备不存在或已解除配对")
    return {"revoked": True, "device_id": device_id}


# --------------------------------------------------------------------- helpers

__all__ = ["router", "public_router", "BEACON_VERSION"]
