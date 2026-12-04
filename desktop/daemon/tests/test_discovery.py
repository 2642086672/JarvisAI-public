"""Module C: LAN discovery, 6-digit pairing code, device credentials, replay defence.

Security properties exercised here (V2-UNIFIED module C):

* the beacon announces identity only — no token, no console URL, and it does not
  mutate state, so a LAN scanner learns nothing it can replay;
* ``/discovery/announce`` hands the caller a private ``watch_token``; without it
  the long-poll channel, ``leave`` and ``respond`` are all refused, so a bystander
  who sees the broadcast cannot subscribe to the challenge or answer it;
* the 6-digit code is a **short authentication string**: only the desktop (bearer)
  can mint one, it lives 120 s, allows 5 guesses, and is single use;
* a used ``pair_id`` is spent → replay is ``410``, never a second credential;
* a *retried* approval (Wi-Fi retransmit) returns the same token inside the grace
  window, and only for the same watch channel — the phone cannot lock itself out;
* ``audit.jsonl`` carries ``pair_id``/``phone_id`` and a truncated fingerprint, never
  the code and never a token;
* a paired phone gets a device token that opens memory/projects/cost and is refused
  by console-only routes with ``403`` (not ``401``: ``401`` tells the phone its
  token went stale and makes it nag the operator to pair again);
* ``devices.json`` stores only SHA-256 digests, and re-pairing a ``phone_id``
  revokes the previous credential.
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Dict, Iterator

import pytest
from fastapi.testclient import TestClient

from app.container import DesktopApp
from app.main import create_app
from app.services import discovery as discovery_module
from app.services.devices import (
    MAX_DEVICES,
    TOKEN_PREFIX,
    DeviceRegistry,
    digest,
)
from app.services.discovery import (
    CHALLENGE_TTL_SECONDS,
    MAX_RESPOND_ATTEMPTS,
    PRESENCE_TTL_SECONDS,
    REPLAY_GRACE_SECONDS,
    DiscoveryError,
    DiscoveryService,
    codes_match,
    format_code,
)

SENTINEL_CODE = "482910"


# --------------------------------------------------------------------------- helpers
class Clock:
    """Manually advanced clock, so a 120 s TTL costs no wall time."""

    def __init__(self, start: float = 2_000_000.0) -> None:
        self.now = start

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


@pytest.fixture()
def clock() -> Clock:
    return Clock()


@pytest.fixture()
def service(clock: Clock) -> DiscoveryService:
    return DiscoveryService(audit=None, clock=clock)


@pytest.fixture()
def desktop(store) -> DesktopApp:
    store.update({"device_name": "Test-Desktop", "listen_port": 17890})
    return DesktopApp(store)


@pytest.fixture()
def api(store, desktop) -> Iterator[TestClient]:
    app = create_app(store, desktop=desktop)
    with TestClient(app) as client:
        yield client


def headers(client: TestClient) -> Dict[str, str]:
    return {"Authorization": "Bearer " + client.app.state.desktop.store.config.api_token}


def announce(client: TestClient, phone_id: str = "phone-abc", **extra: Any) -> Dict[str, Any]:
    payload = {"phone_id": phone_id, "device_name": "Pixel 8", "os": "android"}
    payload.update(extra)
    response = client.post("/api/v1/discovery/announce", json=payload)
    assert response.status_code == 200, response.text
    return response.json()


def start_pair(client: TestClient, phone_id: str = "phone-abc") -> Dict[str, Any]:
    response = client.post(
        "/api/v1/discovery/pair", headers=headers(client), json={"phone_id": phone_id}
    )
    assert response.status_code == 200, response.text
    return response.json()


def respond(
    client: TestClient,
    watch_token: str,
    pair_id: str,
    code: str,
    decision: str = "approve",
    phone_id: str = "phone-abc",
) -> Any:
    return client.post(
        "/api/v1/pairing/respond",
        json={
            "phone_id": phone_id,
            "watch_token": watch_token,
            "pair_id": pair_id,
            "code": code,
            "decision": decision,
            "os": "android",
        },
    )


def codes_in(payload: Dict[str, Any]) -> str:
    """Pull the pushed code out of a poll payload (the phone's own view)."""
    for event in payload.get("events", []):
        if event.get("type") == "pairing_request":
            return event["data"]["code"]
    raise AssertionError(f"no pairing_request in {payload}")


# ------------------------------------------------------------------------ code format
def test_code_format_is_three_dash_three() -> None:
    assert format_code("482910") == "482-910"
    assert codes_match("482-910", "482910") is True
    assert codes_match(" 482 910 ", "482-910") is True
    assert codes_match("482911", "482-910") is False
    assert codes_match("", "") is False
    assert codes_match(None, SENTINEL_CODE) is False


def test_generated_codes_are_uniform_six_digits(service: DiscoveryService) -> None:
    seen = set()
    for _ in range(200):
        digits = discovery_module.new_code_digits()
        assert re.fullmatch(r"\d{6}", digits), digits
        seen.add(digits)
    # 200 draws from 10^6 must not collapse to a handful of values.
    assert len(seen) > 190


# ---------------------------------------------------------------------------- beacon
def test_beacon_announces_identity_and_no_secret(api: TestClient) -> None:
    response = api.get("/api/v1/discovery/beacon")
    assert response.status_code == 200
    body = response.json()
    assert body["service"] == "jarvisai-desktop"
    assert body["beacon_version"] == 2
    assert body["device_name"] == "Test-Desktop"
    assert body["listen_port"] == 17890
    assert body["pairing"]["mode"] == "desktop_initiated"
    assert body["pairing"]["challenge_ttl"] == CHALLENGE_TTL_SECONDS
    # No credential, and nothing that even looks like one.
    flat = json.dumps(body)
    assert "watch_token" not in flat
    assert TOKEN_PREFIX not in flat
    assert api.app.state.desktop.store.config.api_token not in flat


def test_beacon_does_not_register_anything(api: TestClient) -> None:
    api.get("/api/v1/discovery/beacon")
    snapshot = api.app.state.desktop.discovery.snapshot()
    assert snapshot["phones"] == []


def test_beacon_reports_lan_state_honestly(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    # Default config binds loopback, so a phone on the Wi-Fi cannot reach it and the
    # beacon must say so instead of letting the App spin on a doomed sweep.
    assert api.get("/api/v1/discovery/beacon").json()["lan_enabled"] is False

    # ``sanitized()`` clamps any host back to loopback unless the operator opted in —
    # so this also proves the beacon follows the *sanitised* value, not the requested one.
    monkeypatch.setenv("JARVIS_DESKTOP_ALLOW_LAN", "1")
    api.app.state.desktop.store.update({"listen_host": "0.0.0.0"})
    assert api.get("/api/v1/discovery/beacon").json()["lan_enabled"] is True

    monkeypatch.delenv("JARVIS_DESKTOP_ALLOW_LAN", raising=False)
    api.app.state.desktop.store.update({"listen_host": "0.0.0.0"})
    assert api.app.state.desktop.config.listen_host == "127.0.0.1"
    assert api.get("/api/v1/discovery/beacon").json()["lan_enabled"] is False


# -------------------------------------------------------------------------- announce
def test_announce_returns_private_watch_token(api: TestClient) -> None:
    first = announce(api, app_version="2.0.1")
    assert first["phone_id"] == "phone-abc"
    assert len(first["watch_token"]) >= 32
    assert first["presence_ttl"] == PRESENCE_TTL_SECONDS
    # Rotation on re-announce: a second app instance must not inherit the channel.
    second = announce(api, app_version="2.0.1")
    assert second["watch_token"] != first["watch_token"]


def test_announce_surfaces_manual_ip_hint_when_loopback(api: TestClient) -> None:
    assert announce(api)["manual_ip_hint"] is True


def test_announce_rejects_unknown_fields(api: TestClient) -> None:
    response = api.post(
        "/api/v1/discovery/announce",
        json={"phone_id": "p1", "device_name": "X", "os": "ios", "sneaky": 1},
    )
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_request"


def test_announce_requires_phone_id(api: TestClient) -> None:
    response = api.post("/api/v1/discovery/announce", json={"device_name": "X"})
    assert response.status_code == 400


# ------------------------------------------------------------------------ long poll
def test_poll_requires_the_watch_token(api: TestClient) -> None:
    announce(api)
    response = api.get(
        "/api/v1/discovery/events",
        params={"phone_id": "phone-abc", "watch_token": "wrong", "timeout": 0},
    )
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "discovery_watch_invalid"


def test_poll_unknown_phone_is_404(api: TestClient) -> None:
    response = api.get(
        "/api/v1/discovery/events",
        params={"phone_id": "never-announced", "watch_token": "x", "timeout": 0},
    )
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "discovery_unknown_phone"


def test_poll_delivers_the_pushed_challenge(api: TestClient) -> None:
    token = announce(api)["watch_token"]
    challenge = start_pair(api)
    polled = api.get(
        "/api/v1/discovery/events",
        params={"phone_id": "phone-abc", "watch_token": token, "timeout": 0},
    ).json()
    assert codes_in(polled) == challenge["code"]
    # The phone reads the code from its own channel; the dash is presentation only.
    assert polled["cursor"] > 0
    second = api.get(
        "/api/v1/discovery/events",
        params={
            "phone_id": "phone-abc",
            "watch_token": token,
            "since": polled["cursor"],
            "timeout": 0,
        },
    ).json()
    assert second["events"] == []


def test_poll_does_not_replay_delivered_events(api: TestClient) -> None:
    token = announce(api)["watch_token"]
    first = api.get(
        "/api/v1/discovery/events",
        params={"phone_id": "phone-abc", "watch_token": token, "timeout": 0},
    ).json()
    assert [event["type"] for event in first["events"]] == ["welcome"]
    scrolled = api.get(
        "/api/v1/discovery/events",
        params={
            "phone_id": "phone-abc",
            "watch_token": token,
            "since": first["cursor"],
            "timeout": 0,
        },
    ).json()
    assert scrolled["events"] == []


def test_poll_is_silent_for_a_bystander(api: TestClient) -> None:
    """Two phones on the same Wi-Fi: one must not read the other's channel."""
    alice = announce(api, phone_id="alice")["watch_token"]
    start_pair(api, phone_id="alice")
    announce(api, phone_id="mallory")
    response = api.get(
        "/api/v1/discovery/events",
        params={"phone_id": "alice", "watch_token": "mallory-guess", "timeout": 0},
    )
    assert response.status_code == 401
    # And Mallory's own channel is empty.
    own = api.get(
        "/api/v1/discovery/events",
        params={"phone_id": "mallory", "watch_token": alice, "timeout": 0},
    )
    assert own.status_code == 401


# ------------------------------------------------------------------------------ leave
def test_leave_drops_presence_and_needs_the_watch_token(api: TestClient) -> None:
    token = announce(api)["watch_token"]
    assert api.get("/api/v1/discovery/devices", headers=headers(api)).json()["phones"][0][
        "online"
    ]
    refused = api.post(
        "/api/v1/discovery/leave", json={"phone_id": "phone-abc", "watch_token": "nope"}
    )
    assert refused.status_code == 401
    left = api.post(
        "/api/v1/discovery/leave", json={"phone_id": "phone-abc", "watch_token": token}
    )
    assert left.status_code == 200
    assert left.json()["left"] is True
    assert left.json()["online_count"] == 0
    assert api.get("/api/v1/discovery/devices", headers=headers(api)).json()["phones"] == []


def test_leave_expires_a_pending_challenge(api: TestClient) -> None:
    token = announce(api)["watch_token"]
    challenge = start_pair(api)
    api.post("/api/v1/discovery/leave", json={"phone_id": "phone-abc", "watch_token": token})
    status = api.get(f"/api/v1/discovery/pair/{challenge['pair_id']}", headers=headers(api))
    assert status.status_code == 200
    assert status.json()["status"] == "expired"


# -------------------------------------------------------------------- pairing request
def test_pair_requires_console_bearer(api: TestClient) -> None:
    announce(api)
    response = api.post("/api/v1/discovery/pair", json={"phone_id": "phone-abc"})
    assert response.status_code == 401


def test_pair_requires_a_live_phone(api: TestClient) -> None:
    response = api.post(
        "/api/v1/discovery/pair", headers=headers(api), json={"phone_id": "ghost"}
    )
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "discovery_unknown_phone"


def test_pair_refuses_a_second_pending_challenge(api: TestClient) -> None:
    announce(api)
    start_pair(api)
    second = api.post(
        "/api/v1/discovery/pair", headers=headers(api), json={"phone_id": "phone-abc"}
    )
    assert second.status_code == 409
    assert second.json()["error"]["code"] == "pairing_already_pending"


def test_pair_code_expires_after_ttl(service: DiscoveryService, clock: Clock) -> None:
    service.announce(phone_id="p1", device_name="X", os_name="android")
    challenge = service.start_pairing("p1")
    clock.advance(CHALLENGE_TTL_SECONDS + 1)
    assert service.challenge_status(challenge["pair_id"])["status"] == "expired"


def test_preview_never_leaks_the_code_to_an_unpaired_caller(api: TestClient) -> None:
    """The code is only on the desktop console (bearer) and the phone's own channel."""
    token = announce(api)["watch_token"]
    challenge = start_pair(api)
    assert api.get(f"/api/v1/discovery/pair/{challenge['pair_id']}").status_code == 401
    own = api.get(
        "/api/v1/discovery/events",
        params={"phone_id": "phone-abc", "watch_token": token, "timeout": 0},
    ).json()
    assert codes_in(own) == challenge["code"]


def test_cancel_pairing_kills_the_challenge(api: TestClient) -> None:
    announce(api)
    challenge = start_pair(api)
    response = api.delete(
        f"/api/v1/discovery/pair/{challenge['pair_id']}", headers=headers(api)
    )
    assert response.status_code == 200
    gone = api.get(f"/api/v1/discovery/pair/{challenge['pair_id']}", headers=headers(api))
    assert gone.status_code == 404
    # And the phone cannot approve a cancelled challenge.
    token = announce(api)["watch_token"]
    assert respond(api, token, challenge["pair_id"], challenge["code"]).status_code == 404


# --------------------------------------------------------------------- respond: happy
def test_respond_approves_and_mints_a_device_token(api: TestClient) -> None:
    token = announce(api)["watch_token"]
    challenge = start_pair(api)
    response = respond(api, token, challenge["pair_id"], challenge["code"])
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["approved"] is True
    assert body["token"].startswith(TOKEN_PREFIX)
    assert body["device"]["phone_id"] == "phone-abc"
    assert body["services"]["jme"]["enabled"] is True
    assert body["sync"]["trigger"] == "incremental"

    # The device token opens tier-2 routes...
    device_headers = {"Authorization": "Bearer " + body["token"]}
    assert api.get("/api/v1/jme/status", headers=device_headers).status_code == 200
    assert api.get("/api/v1/bridge/projects", headers=device_headers).status_code == 200
    # ...and is refused by console-only ones with 403 (not 401).
    console_call = api.get("/api/v1/settings", headers=device_headers)
    assert console_call.status_code == 403
    assert console_call.json()["error"]["code"] == "console_only"


def test_reject_revokes_nothing(api: TestClient) -> None:
    token = announce(api)["watch_token"]
    challenge = start_pair(api)
    body = respond(api, token, challenge["pair_id"], challenge["code"], decision="reject").json()
    assert body["approved"] is False
    assert body["rejected"] is True
    assert "token" not in body
    assert api.get("/api/v1/discovery/paired", headers=headers(api)).json()["count"] == 0


def test_wrong_code_counts_down_then_locks(api: TestClient) -> None:
    token = announce(api)["watch_token"]
    challenge = start_pair(api)
    for attempt in range(MAX_RESPOND_ATTEMPTS):
        response = respond(api, token, challenge["pair_id"], "000000")
        assert response.status_code == 401, attempt
        assert response.json()["error"]["code"] == "pairing_code_invalid"
    # The challenge is destroyed: even the correct code no longer works.
    locked = respond(api, token, challenge["pair_id"], challenge["code"])
    assert locked.status_code == 429
    assert locked.json()["error"]["code"] == "pairing_too_many_attempts"


def test_respond_after_ttl_is_expired(clock: Clock) -> None:
    service = DiscoveryService(audit=None, clock=clock)
    announced = service.announce(phone_id="p1", device_name="X", os_name="android")
    challenge = service.start_pairing("p1")
    clock.advance(CHALLENGE_TTL_SECONDS + 1)
    with pytest.raises(DiscoveryError) as excinfo:
        service.respond(
            phone_id="p1",
            watch_token=announced["watch_token"],
            pair_id=challenge["pair_id"],
            code=challenge["code"],
            decision="approve",
            mint_token=lambda *a: {"device": {}, "token": "t"},
        )
    assert excinfo.value.status == 410
    assert excinfo.value.code == "pairing_expired"


def test_respond_refuses_the_wrong_phone(api: TestClient) -> None:
    announce(api, phone_id="alice")
    challenge = start_pair(api, phone_id="alice")
    mallory_token = announce(api, phone_id="mallory")["watch_token"]
    mismatched = respond(
        api,
        mallory_token,
        challenge["pair_id"],
        challenge["code"],
        phone_id="mallory",
    )
    assert mismatched.status_code == 403
    assert mismatched.json()["error"]["code"] == "pairing_phone_mismatch"
    assert api.app.state.desktop.devices.list_devices()["count"] == 0


# ------------------------------------------------------------------- replay / retry
def test_approved_pair_id_cannot_be_replayed_for_a_second_token(api: TestClient) -> None:
    token = announce(api)["watch_token"]
    challenge = start_pair(api)
    first = respond(api, token, challenge["pair_id"], challenge["code"]).json()
    # Within the grace window the *same* channel gets the same token (Wi-Fi retransmit).
    repeat = respond(api, token, challenge["pair_id"], challenge["code"])
    assert repeat.status_code == 200
    assert repeat.json()["token"] == first["token"]
    # A different caller cannot harvest it.
    announce(api, phone_id="phone-abc")
    rotated = announce(api)["watch_token"]
    stolen = respond(api, rotated, challenge["pair_id"], challenge["code"])
    assert stolen.status_code == 410
    assert stolen.json()["error"]["code"] == "pairing_answered"


def test_replay_after_grace_window_is_410(service: DiscoveryService, clock: Clock) -> None:
    announced = service.announce(phone_id="p1", device_name="X", os_name="android")
    challenge = service.start_pairing("p1")
    minted: Dict[str, Any] = {"device": {"device_id": "d1"}, "token": "jvd_first"}

    service.respond(
        phone_id="p1",
        watch_token=announced["watch_token"],
        pair_id=challenge["pair_id"],
        code=challenge["code"],
        decision="approve",
        mint_token=lambda *args: minted,
    )
    clock.advance(REPLAY_GRACE_SECONDS + 1)
    with pytest.raises(DiscoveryError) as excinfo:
        service.respond(
            phone_id="p1",
            watch_token=announced["watch_token"],
            pair_id=challenge["pair_id"],
            code=challenge["code"],
            decision="approve",
            mint_token=lambda *args: minted,
        )
    assert excinfo.value.status == 410


def test_device_token_is_not_accepted_after_revocation(api: TestClient) -> None:
    token = announce(api)["watch_token"]
    challenge = start_pair(api)
    body = respond(api, token, challenge["pair_id"], challenge["code"]).json()
    device_headers = {"Authorization": "Bearer " + body["token"]}
    assert api.get("/api/v1/jme/status", headers=device_headers).status_code == 200
    revoked = api.delete(
        f"/api/v1/discovery/paired/{body['device']['device_id']}", headers=headers(api)
    )
    assert revoked.status_code == 200
    assert api.get("/api/v1/jme/status", headers=device_headers).status_code == 401


def test_repairing_a_phone_revokes_the_old_credential(api: TestClient) -> None:
    first_token = announce(api)["watch_token"]
    challenge_one = start_pair(api)
    approved_one = respond(api, first_token, challenge_one["pair_id"], challenge_one["code"]).json()
    second_token = announce(api)["watch_token"]
    challenge_two = start_pair(api)
    approved_two = respond(api, second_token, challenge_two["pair_id"], challenge_two["code"]).json()
    assert approved_one["token"] != approved_two["token"]
    assert (
        api.get(
            "/api/v1/jme/status",
            headers={"Authorization": "Bearer " + approved_one["token"]},
        ).status_code
        == 401
    )
    assert (
        api.get(
            "/api/v1/jme/status",
            headers={"Authorization": "Bearer " + approved_two["token"]},
        ).status_code
        == 200
    )
    listed = api.get("/api/v1/discovery/paired", headers=headers(api)).json()
    assert listed["active_count"] == 1
    assert listed["count"] == 2


# -------------------------------------------------------------------------- audit
def test_audit_never_records_the_code_or_a_token(api: TestClient) -> None:
    token = announce(api)["watch_token"]
    challenge = start_pair(api)
    plain = challenge["code"].replace("-", "")
    body = respond(api, token, challenge["pair_id"], challenge["code"]).json()
    audit_path = Path(api.app.state.desktop.store.audit_path)
    text = audit_path.read_text(encoding="utf-8")
    assert plain not in text
    assert body["token"] not in text
    assert token not in text
    records = [json.loads(line) for line in text.splitlines() if line.strip()]
    actions = {record["action"] for record in records}
    assert "discovery.pair.start" in actions
    assert "discovery.pair.respond" in actions
    for record in records:
        if record["action"] == "discovery.pair.start":
            assert record["code_fingerprint"].startswith("sha256:")
            assert len(record["code_fingerprint"]) == len("sha256:") + 8


def test_bad_code_attempts_are_audited_without_the_guess(api: TestClient) -> None:
    token = announce(api)["watch_token"]
    challenge = start_pair(api)
    respond(api, token, challenge["pair_id"], "135790")
    text = Path(api.app.state.desktop.store.audit_path).read_text(encoding="utf-8")
    assert "135790" not in text
    assert "discovery.pair.bad_code" in text


# ------------------------------------------------------------------- device registry
def test_devices_file_stores_only_digests(tmp_path: Path) -> None:
    registry = DeviceRegistry(tmp_path / "devices.json")
    minted = registry.pair("phone-1", "Pixel", "android", app_version="2.0.1")
    raw = (tmp_path / "devices.json").read_text(encoding="utf-8")
    assert minted["token"] not in raw
    assert digest(minted["token"]) in raw
    assert registry.verify(minted["token"]).device_id == minted["device"]["device_id"]
    assert registry.verify("jvd_not-a-real-token") is None
    assert registry.verify("") is None
    assert registry.verify(None) is None


def test_device_registry_bounds_its_file(tmp_path: Path) -> None:
    registry = DeviceRegistry(tmp_path / "devices.json")
    tokens = [registry.pair(f"phone-{index}", "X", "android")["token"] for index in range(MAX_DEVICES + 4)]
    listed = registry.list_devices()
    assert listed["count"] <= MAX_DEVICES
    # The newest credentials survive; the oldest are the ones rotated out.
    assert registry.verify(tokens[-1]) is not None


def test_device_registry_reloads_from_disk(tmp_path: Path) -> None:
    path = tmp_path / "devices.json"
    first = DeviceRegistry(path)
    minted = first.pair("phone-1", "Pixel", "android")
    second = DeviceRegistry(path)
    assert second.verify(minted["token"]) is not None
    assert second.get(minted["device"]["device_id"]) is not None


def test_device_registry_survives_a_corrupt_file(tmp_path: Path) -> None:
    path = tmp_path / "devices.json"
    path.write_text("{ not json", encoding="utf-8")
    registry = DeviceRegistry(path)
    assert registry.list_devices()["count"] == 0
    # The broken file is left for forensics, not silently replaced.
    assert path.read_text(encoding="utf-8") == "{ not json"


def test_revoke_phone_kills_every_live_credential(tmp_path: Path) -> None:
    registry = DeviceRegistry(tmp_path / "devices.json")
    first = registry.pair("phone-1", "A", "android")["token"]
    registry.revoke_phone("phone-1")
    second = registry.pair("phone-1", "A", "android")["token"]
    assert registry.verify(first) is None
    assert registry.verify(second) is not None
    assert registry.revoke_phone("phone-1") == 1


def test_device_public_dict_never_exposes_the_digest(tmp_path: Path) -> None:
    registry = DeviceRegistry(tmp_path / "devices.json")
    registry.pair("phone-1", "Pixel", "android")
    entry = registry.list_devices()["devices"][0]
    assert "token_hash" not in entry
    assert "token" not in entry
    assert entry["revoked"] is False


def test_reannounce_clears_stale_pairing_challenges_and_events(api: TestClient) -> None:
    """Reconnecting the phone app (new announce + since=0) must never replay old challenges."""
    first_token = announce(api)["watch_token"]
    challenge = start_pair(api)
    first_poll = api.get(
        "/api/v1/discovery/events",
        params={"phone_id": "phone-abc", "watch_token": first_token, "timeout": 0},
    ).json()
    assert any(ev["type"] == "pairing_request" for ev in first_poll["events"])

    # Simulate phone app restarting/reconnecting Expo and calling announce + poll(since=0).
    second_token = announce(api)["watch_token"]
    second_poll = api.get(
        "/api/v1/discovery/events",
        params={"phone_id": "phone-abc", "watch_token": second_token, "since": 0, "timeout": 0},
    ).json()
    assert [ev["type"] for ev in second_poll["events"]] == ["welcome"]

    status = api.get(f"/api/v1/discovery/pair/{challenge['pair_id']}", headers=headers(api)).json()
    assert status["status"] == "expired"


def test_reject_without_code_is_accepted(api: TestClient) -> None:
    """A phone dismissing/rejecting a challenge with its watch_token needs no 6-digit code."""
    token = announce(api)["watch_token"]
    challenge = start_pair(api)
    res = respond(api, token, challenge["pair_id"], "", decision="reject")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["approved"] is False
    assert body["rejected"] is True
