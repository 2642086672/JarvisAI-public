"""LAN discovery + desktop-initiated pairing (module C).

Flow (matching the phone contract one-for-one)
----------------------------------------------
1. ``GET  /api/v1/discovery/beacon``      the phone's ``/24`` sweep finds us;
2. ``POST /api/v1/discovery/announce``    the phone reports ``phone_id``/name/OS and
   receives a ``watch_token`` — the only credential it has until it is paired;
3. ``GET  /api/v1/discovery/events``      long-poll: presence refresh + a pushed
   pairing challenge;
4. ``POST /api/v1/discovery/pair``        *(desktop, bearer)* the operator clicks
   「配对连接」; we mint a 6-digit verification code (``482-910``) and push it;
5. ``POST /api/v1/pairing/respond``       *(phone, watch token)* the human compared
   the two screens and pressed 同意; we mint the device token and return it.

Threat model
------------
The phone learns the code *from the desktop*, so the code alone proves nothing —
it is a **short authentication string**: what defeats a LAN man-in-the-middle is
the human comparing the digits shown on the desktop with the digits shown on the
phone. Everything else is bookkeeping around that:

* ``watch_token`` — 32 bytes of entropy, returned only to the announcing phone, so
  a bystander who sees the broadcast cannot subscribe to the challenge or answer
  it. It is stored as a SHA-256 digest, exactly like a device token.
* 6 digits, ``120 s`` TTL, ``5`` attempts, single use. Only the desktop can mint a
  challenge (bearer auth), so the 10^6 space cannot be ground down by replaying
  ``/pair``; and 5 guesses inside 120 s is 5 in 10^6.
* A used ``pair_id`` is remembered as spent → a replay is ``410``, never a fresh
  token.
* A retry of the *same* approval (a flaky Wi-Fi retransmit) replays the **same**
  token from a 120 s in-memory grace window, so the phone cannot be locked out by
  its own network — but only for the same ``watch_token``.

Audit lines carry ``pair_id``/``phone_id`` and a truncated SHA-256 of the code.
Never the code, never a token.
"""
from __future__ import annotations

import hashlib
import hmac
import secrets
import threading
import time
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable, Deque, Dict, List, Optional

#: How long a phone stays "online" after its last announce/poll.
PRESENCE_TTL_SECONDS = 45.0
#: Verification-code lifetime (contract: 120 s).
CHALLENGE_TTL_SECONDS = 120
#: Guesses allowed against one challenge before it is destroyed.
MAX_RESPOND_ATTEMPTS = 5
#: How long an issued token stays replayable for a retried approval.
REPLAY_GRACE_SECONDS = 120
MAX_EVENTS = 128
MAX_PRESENCES = 32
MIN_POLL_SECONDS = 0.0
MAX_POLL_SECONDS = 25.0
DEFAULT_POLL_SECONDS = 20.0
#: Codes are shown as ``482-910``; the dash is presentation only.
CODE_GROUP = 3


def _iso(epoch: float) -> str:
    return datetime.fromtimestamp(epoch, timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def digest(value: str) -> str:
    return hashlib.sha256(str(value or "").encode("utf-8")).hexdigest()


def fingerprint(value: str, keep: int = 8) -> str:
    return f"sha256:{digest(value)[:keep]}"


def format_code(digits: str) -> str:
    return f"{digits[:CODE_GROUP]}-{digits[CODE_GROUP:]}"


def new_code_digits() -> str:
    """Six digits, zero-padded, uniform over ``000000``–``999999``."""
    return f"{secrets.randbelow(1_000_000):06d}"


def codes_match(left: str, right: str) -> bool:
    """Compare two 6-digit codes ignoring the display dash, in constant time."""
    a = str(left or "").replace("-", "").replace(" ", "").strip()
    b = str(right or "").replace("-", "").replace(" ", "").strip()
    if not a or not b:
        return False
    try:
        return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))
    except (TypeError, UnicodeError):  # pragma: no cover - defensive
        return False


def clamp_poll(value: Any) -> float:
    try:
        seconds = float(value)
    except (TypeError, ValueError):
        return DEFAULT_POLL_SECONDS
    return max(MIN_POLL_SECONDS, min(seconds, MAX_POLL_SECONDS))


class DiscoveryError(Exception):
    """Failure carrying the HTTP status the router must return."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = int(status)
        self.code = code
        self.message = message


@dataclass
class PhonePresence:
    phone_id: str
    device_name: str
    os_name: str
    app_version: str
    watch_digest: str
    ip: str
    first_seen: float
    last_seen: float

    def public(self, now: float) -> Dict[str, Any]:
        return {
            "phone_id": self.phone_id,
            "device_name": self.device_name,
            "os": self.os_name,
            "app_version": self.app_version,
            "ip": self.ip,
            "first_seen": _iso(self.first_seen),
            "last_seen": _iso(self.last_seen),
            "online": (now - self.last_seen) <= PRESENCE_TTL_SECONDS,
            "seconds_since_seen": max(0, int(round(now - self.last_seen))),
        }


@dataclass
class Challenge:
    pair_id: str
    phone_id: str
    digits: str
    created_at: float
    expires_at: float
    attempts: int = 0
    status: str = "pending"  # pending | approved | rejected | expired
    decided_at: Optional[float] = None

    def expired(self, now: float) -> bool:
        return now >= self.expires_at

    def public(self, now: float) -> Dict[str, Any]:
        return {
            "pair_id": self.pair_id,
            "phone_id": self.phone_id,
            "code": format_code(self.digits),
            "status": "expired" if (self.status == "pending" and self.expired(now)) else self.status,
            "expires_at": _iso(self.expires_at),
            "expires_in": max(0, int(round(self.expires_at - now))),
            "attempts_left": max(0, MAX_RESPOND_ATTEMPTS - self.attempts),
        }


@dataclass
class _Event:
    seq: int
    type: str
    at: str
    data: Dict[str, Any] = field(default_factory=dict)


class DiscoveryService:
    """Presence + challenge + long-poll broker. One instance per daemon."""

    def __init__(self, audit: Any = None, clock: Callable[[], float] = time.time) -> None:
        self._cond = threading.Condition()
        self._presences: Dict[str, PhonePresence] = {}
        self._events: Dict[str, Deque[_Event]] = {}
        self._seq: Dict[str, int] = {}
        self._challenges: Dict[str, Challenge] = {}
        #: pair_ids already answered → replay is ``410``, not a second token.
        self._spent: Dict[str, float] = {}
        #: pair_id -> (watch_digest, token, expires_at) so a Wi-Fi retransmit is
        #: answerable with the same token instead of a dead end.
        self._issued: Dict[str, tuple] = {}
        self.audit = audit
        self._clock = clock

    # ------------------------------------------------------------------ helpers
    def _log(self, action: str, **fields: Any) -> None:
        if self.audit is not None:
            try:
                self.audit.append(action, **fields)
            except Exception:  # pragma: no cover - audit must never break pairing
                pass

    def _emit_locked(self, phone_id: str, event_type: str, data: Dict[str, Any]) -> _Event:
        seq = self._seq.get(phone_id, 0) + 1
        self._seq[phone_id] = seq
        event = _Event(seq=seq, type=event_type, at=_iso(self._clock()), data=data)
        bucket = self._events.setdefault(phone_id, deque(maxlen=MAX_EVENTS))
        bucket.append(event)
        self._cond.notify_all()
        return event

    def _prune_locked(self, now: float) -> None:
        for phone_id, presence in list(self._presences.items()):
            if now - presence.last_seen > PRESENCE_TTL_SECONDS * 4:
                self._presences.pop(phone_id, None)
                self._events.pop(phone_id, None)
                self._seq.pop(phone_id, None)
        for pair_id, challenge in list(self._challenges.items()):
            if challenge.status == "pending" and challenge.expired(now):
                challenge.status = "expired"
        for pair_id, spent_at in list(self._spent.items()):
            if now - spent_at > CHALLENGE_TTL_SECONDS * 4:
                self._spent.pop(pair_id, None)
        for pair_id, entry in list(self._issued.items()):
            if now > entry[2]:
                self._issued.pop(pair_id, None)
        while len(self._presences) > MAX_PRESENCES:
            oldest = min(self._presences.values(), key=lambda item: item.last_seen)
            self._presences.pop(oldest.phone_id, None)
            self._events.pop(oldest.phone_id, None)
            self._seq.pop(oldest.phone_id, None)

    # ----------------------------------------------------------------- presence
    def announce(
        self,
        phone_id: str,
        device_name: str,
        os_name: str,
        app_version: str = "",
        ip: str = "",
    ) -> Dict[str, Any]:
        """Register a phone (or refresh it) and hand it its ``watch_token``.

        The token rotates on every announce: a phone announces once per session and
        then keeps the session alive with ``poll``, so rotation is what stops a
        second app instance from silently inheriting the first one's watch channel.
        """
        phone = str(phone_id or "").strip()
        if not phone or len(phone) > 128:
            raise DiscoveryError(400, "invalid_request", "phone_id 非法")
        token = secrets.token_urlsafe(32)
        now = self._clock()
        with self._cond:
            self._prune_locked(now)
            existing = self._presences.get(phone)
            presence = PhonePresence(
                phone_id=phone,
                device_name=str(device_name or "JarvisAI Mobile")[:80],
                os_name=str(os_name or "")[:40],
                app_version=str(app_version or "")[:40],
                watch_digest=digest(token),
                ip=str(ip or "")[:64],
                first_seen=existing.first_seen if existing else now,
                last_seen=now,
            )
            self._presences[phone] = presence
            # A fresh announce starts a new watch session; clear stale events and
            # expire any leftover pending challenge so reconnecting with since=0
            # never replays old pairing prompts.
            self._events[phone] = deque(maxlen=MAX_EVENTS)
            self._seq.setdefault(phone, 0)
            for challenge in self._challenges.values():
                if challenge.phone_id == phone and challenge.status == "pending":
                    challenge.status = "expired"
            self._emit_locked(
                phone,
                "welcome",
                {
                    "phone_id": phone,
                    "device_name": presence.device_name,
                },
            )
        self._log(
            "discovery.announce",
            phone_id=phone,
            device_name=presence.device_name,
            os=presence.os_name,
            watch_fingerprint=fingerprint(token),
        )
        return {
            "phone_id": phone,
            "watch_token": token,
            "presence_ttl": PRESENCE_TTL_SECONDS,
            "poll_timeout": DEFAULT_POLL_SECONDS,
            "server_time": _iso(now),
        }

    def _require_watch_locked(self, phone_id: str, watch_token: str) -> PhonePresence:
        phone = str(phone_id or "").strip()
        presence = self._presences.get(phone)
        if presence is None:
            raise DiscoveryError(404, "discovery_unknown_phone", "手机未报到或已离线，请重新开启开关")
        presented = digest(str(watch_token or ""))
        if not hmac.compare_digest(presented, presence.watch_digest):
            # Never echo the presented token; an error message that repeats input is
            # a log-injection and a credential-leak vector.
            raise DiscoveryError(401, "discovery_watch_invalid", "等待通道凭据无效，请重新报到")
        return presence

    def poll(
        self,
        phone_id: str,
        watch_token: str,
        since: int = 0,
        timeout_seconds: Any = DEFAULT_POLL_SECONDS,
    ) -> Dict[str, Any]:
        """Long-poll: return events after ``since``, or wait up to the timeout.

        Presence is refreshed by the poll itself, so a phone that is sitting on the
        channel does not have to re-announce every few seconds.
        """
        if isinstance(since, bool):
            since = 0
        try:
            cursor = max(0, int(since or 0))
        except (TypeError, ValueError):
            raise DiscoveryError(400, "invalid_request", "since 必须是整数")
        wait = clamp_poll(timeout_seconds)
        deadline = time.monotonic() + wait
        with self._cond:
            presence = self._require_watch_locked(phone_id, watch_token)
            presence.last_seen = self._clock()
            self._prune_locked(self._clock())
            while True:
                bucket = self._events.get(presence.phone_id, deque())
                fresh = [event for event in bucket if event.seq > cursor]
                if fresh:
                    break
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    break
                self._cond.wait(min(remaining, 1.0))
                presence.last_seen = self._clock()
            fresh = [event for event in self._events.get(presence.phone_id, deque()) if event.seq > cursor]
            oldest = self._events[presence.phone_id][0].seq if self._events.get(presence.phone_id) else 0
            next_since = fresh[-1].seq if fresh else cursor
            gap = bool(cursor and oldest and cursor < oldest - 1)
            payload = {
                "phone_id": presence.phone_id,
                "events": [
                    {"seq": event.seq, "type": event.type, "at": event.at, "data": event.data}
                    for event in fresh
                ],
                "cursor": next_since,
                "gap": gap,
                "poll_timeout": DEFAULT_POLL_SECONDS,
            }
        return payload

    def touch(self, phone_id: str) -> None:
        """Mark a phone online without a poll (used by any device-authenticated call)."""
        with self._cond:
            presence = self._presences.get(str(phone_id or ""))
            if presence is not None:
                presence.last_seen = self._clock()

    def leave(self, phone_id: str, watch_token: str) -> Dict[str, Any]:
        """The phone turned its switch off: verify its channel, then drop presence.

        The credential is the ``watch_token``, not a device token: a phone that
        never paired still has to be able to stop advertising itself, and the watch
        token is the only thing it holds. Requiring it is what stops a bystander on
        the same Wi-Fi from hiding the operator's own phone from the device list.

        Any pending challenge aimed at that phone is expired rather than deleted, so
        ``GET /discovery/pair/{id}`` reports ``expired`` instead of a mysterious
        ``404`` while the operator stares at a code nobody can answer any more.
        """
        phone = str(phone_id or "").strip()
        with self._cond:
            presence = self._require_watch_locked(phone, watch_token)
            self._presences.pop(presence.phone_id, None)
            self._events.pop(presence.phone_id, None)
            self._seq.pop(presence.phone_id, None)
            now = self._clock()
            for challenge in self._challenges.values():
                if challenge.phone_id == presence.phone_id and challenge.status == "pending":
                    challenge.status = "expired"
            self._prune_locked(now)
            online = sum(
                1 for item in self._presences.values() if (now - item.last_seen) <= PRESENCE_TTL_SECONDS
            )
        self._log("discovery.leave", phone_id=phone)
        return {"left": True, "phone_id": phone, "online_count": online}

    def list_phones(self) -> Dict[str, Any]:
        now = self._clock()
        with self._cond:
            self._prune_locked(now)
            items = [
                presence.public(now)
                for presence in sorted(
                    self._presences.values(), key=lambda item: item.last_seen, reverse=True
                )
            ]
        return {
            "phones": items,
            "count": len(items),
            "online_count": sum(1 for item in items if item["online"]),
            "presence_ttl": PRESENCE_TTL_SECONDS,
        }

    # ----------------------------------------------------------------- challenge
    def start_pairing(self, phone_id: str) -> Dict[str, Any]:
        """Mint a 6-digit verification code and push it to the phone's channel."""
        phone = str(phone_id or "").strip()
        now = self._clock()
        with self._cond:
            self._prune_locked(now)
            presence = self._presences.get(phone)
            if presence is None:
                raise DiscoveryError(404, "discovery_unknown_phone", "该手机不在线，请让它在设置中重新开启开关")
            if (now - presence.last_seen) > PRESENCE_TTL_SECONDS:
                raise DiscoveryError(409, "discovery_phone_offline", "该手机已离线，请重新开启开关")
            # One live challenge per phone: a second click must not orphan the first,
            # because the operator is looking at the code from the first one.
            for existing in self._challenges.values():
                if existing.phone_id == phone and existing.status == "pending" and not existing.expired(now):
                    raise DiscoveryError(
                        409,
                        "pairing_already_pending",
                        "该手机已有一个待确认的配对请求，请先在手机上确认或拒绝",
                    )
            digits = new_code_digits()
            pair_id = secrets.token_hex(8)
            challenge = Challenge(
                pair_id=pair_id,
                phone_id=phone,
                digits=digits,
                created_at=now,
                expires_at=now + CHALLENGE_TTL_SECONDS,
            )
            self._challenges[pair_id] = challenge
            self._emit_locked(
                phone,
                "pairing_request",
                {
                    "pair_id": pair_id,
                    "code": format_code(digits),
                    "expires_in": CHALLENGE_TTL_SECONDS,
                },
            )
        self._log(
            "discovery.pair.start",
            pair_id=pair_id,
            phone_id=phone,
            code_fingerprint=fingerprint(digits),
            ttl_seconds=CHALLENGE_TTL_SECONDS,
        )
        return challenge.public(now)

    def challenge_status(self, pair_id: str) -> Dict[str, Any]:
        now = self._clock()
        with self._cond:
            self._prune_locked(now)
            challenge = self._challenges.get(str(pair_id or ""))
            if challenge is None:
                if str(pair_id or "") in self._spent:
                    raise DiscoveryError(410, "pairing_answered", "该配对请求已处理")
                raise DiscoveryError(404, "pairing_not_found", "配对请求不存在或已失效")
            return challenge.public(now)

    def cancel_pairing(self, pair_id: str) -> bool:
        with self._cond:
            challenge = self._challenges.pop(str(pair_id or ""), None)
            if challenge is None:
                return False
            if challenge.phone_id in self._presences:
                self._emit_locked(
                    challenge.phone_id,
                    "pairing_cancelled",
                    {"pair_id": challenge.pair_id},
                )
        self._log("discovery.pair.cancel", pair_id=str(pair_id or ""))
        return True

    def respond(
        self,
        phone_id: str,
        watch_token: str,
        pair_id: str,
        code: str,
        decision: str,
        mint_token: Callable[[str, str, str], Dict[str, Any]],
        device_name: str = "",
        os_name: str = "",
    ) -> Dict[str, Any]:
        """Answer a challenge from the phone: ``decision`` is ``approve``/``reject``.

        ``mint_token(phone_id, name, os)`` is injected by the router so this module
        never imports the device registry (and stays trivially testable).
        """
        verdict = str(decision or "").strip().lower()
        if verdict not in ("approve", "reject"):
            raise DiscoveryError(400, "invalid_request", "decision 必须是 approve 或 reject")
        phone = str(phone_id or "").strip()
        now = self._clock()
        with self._cond:
            presence = self._require_watch_locked(phone, watch_token)
            presence.last_seen = now
            challenge = self._challenges.get(str(pair_id or ""))
            if challenge is None:
                if str(pair_id or "") in self._spent:
                    raise DiscoveryError(410, "pairing_answered", "该配对请求已处理，请重新发起")
                raise DiscoveryError(404, "pairing_not_found", "配对请求不存在或已失效")
            if challenge.phone_id != phone:
                # Do not say whose request it is: that would confirm another phone's
                # pair_id to whoever guesses it.
                raise DiscoveryError(403, "pairing_phone_mismatch", "该配对请求不属于本机")
            if challenge.status == "approved":
                # A retried approval from the same phone: hand back the same token so
                # a dropped response cannot force the operator through the whole flow.
                issued = self._issued.get(challenge.pair_id)
                if issued is not None and issued[0] == digest(str(watch_token or "")) and now <= issued[2]:
                    return dict(issued[1])
                raise DiscoveryError(410, "pairing_answered", "该配对请求已处理，请重新发起")
            if challenge.status == "rejected":
                raise DiscoveryError(410, "pairing_answered", "该配对请求已被拒绝")
            if challenge.expired(now):
                challenge.status = "expired"
                raise DiscoveryError(410, "pairing_expired", "核对码已过期，请让电脑端重新发起配对")
            if challenge.attempts >= MAX_RESPOND_ATTEMPTS:
                challenge.status = "rejected"
                self._spent[challenge.pair_id] = now
                raise DiscoveryError(429, "pairing_too_many_attempts", "核对码错误次数过多，请重新发起配对")
            if verdict == "approve" or str(code or "").strip():
                if not codes_match(challenge.digits, code):
                    challenge.attempts += 1
                    self._log(
                        "discovery.pair.bad_code",
                        pair_id=challenge.pair_id,
                        phone_id=phone,
                        attempts=challenge.attempts,
                    )
                    raise DiscoveryError(401, "pairing_code_invalid", "核对码不正确")

            challenge.attempts += 1
            challenge.decided_at = now
            self._spent[challenge.pair_id] = now
            if verdict == "reject":
                challenge.status = "rejected"
                self._emit_locked(phone, "pairing_rejected", {"pair_id": challenge.pair_id})
                result: Optional[Dict[str, Any]] = None
            else:
                challenge.status = "approved"
                minted = mint_token(
                    phone,
                    device_name or presence.device_name,
                    os_name or presence.os_name,
                )
                result = {
                    "approved": True,
                    "pair_id": challenge.pair_id,
                    "device": minted["device"],
                    "token": minted["token"],
                    "services": {
                        "jme": {"base_url": "self", "enabled": True},
                        "bridge": {"enabled": True},
                        "cost": {"enabled": True},
                    },
                    "sync": {"trigger": "incremental", "reason": "pairing_completed"},
                }
                self._issued[challenge.pair_id] = (
                    digest(str(watch_token or "")),
                    result,
                    now + REPLAY_GRACE_SECONDS,
                )
                self._emit_locked(
                    phone,
                    "pairing_approved",
                    {"pair_id": challenge.pair_id, "device_id": minted["device"]["device_id"]},
                )
        self._log(
            "discovery.pair.respond",
            pair_id=str(pair_id or ""),
            phone_id=phone,
            decision=verdict,
        )
        if result is None:
            return {"approved": False, "pair_id": str(pair_id or ""), "rejected": True}
        return result

    # --------------------------------------------------------------------- state
    def snapshot(self) -> Dict[str, Any]:
        now = self._clock()
        with self._cond:
            self._prune_locked(now)
            phones = self.list_phones_locked(now)
            pending = [
                challenge.public(now)
                for challenge in self._challenges.values()
                if challenge.status == "pending" and not challenge.expired(now)
            ]
        return {
            "phones": phones,
            "pending_challenges": pending,
            "presence_ttl": PRESENCE_TTL_SECONDS,
            "challenge_ttl": CHALLENGE_TTL_SECONDS,
        }

    def list_phones_locked(self, now: float) -> List[Dict[str, Any]]:
        return [
            presence.public(now)
            for presence in sorted(self._presences.values(), key=lambda item: item.last_seen, reverse=True)
        ]


__all__ = [
    "CHALLENGE_TTL_SECONDS",
    "DiscoveryError",
    "DiscoveryService",
    "MAX_RESPOND_ATTEMPTS",
    "PRESENCE_TTL_SECONDS",
    "REPLAY_GRACE_SECONDS",
    "clamp_poll",
    "codes_match",
    "format_code",
    "new_code_digits",
]
