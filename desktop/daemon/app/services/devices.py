"""Per-device credentials minted by the LAN pairing flow (module C, step 5).

Why a second credential kind
----------------------------
The console token is a *machine* credential: it unlocks settings, workspace
registration, the JME importer and the pairing console itself. A phone that
paired over Wi-Fi needs memory, projects and cost — and it lives in a pocket
where it can be lost or lent. Handing it the console token would mean "lose your
phone, lose your desktop". So a paired phone gets its own token that is:

* **hashed at rest** — ``devices.json`` stores only a SHA-256 digest, so a copy
  of the file cannot be replayed as a credential, and the plaintext exists only
  inside the single response that answered the phone's approval;
* **revocable** — ``DELETE /api/v1/discovery/paired/{device_id}`` revokes one
  device without touching the console token or other phones;
* **replaceable** — re-pairing the same ``phone_id`` revokes the previous
  credential, so a re-flashed phone cannot leave a live ghost behind;
* **scoped** — device principals are refused by the console-only routes
  (``/settings`` writes, ``/pairing/qr``, ``/jme/import``).

Persistence uses :func:`atomic_write_private`, i.e. ``0600`` on POSIX and an
atomic replace everywhere, because this file is a credential store even though
it holds digests only.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import threading
import time
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from ..config import atomic_write_private

#: Token prefix so a leaked string is recognisable in logs and scanners.
TOKEN_PREFIX = "jvd_"
#: A phone is not a datacentre; more than this means somebody is re-pairing in a loop.
MAX_DEVICES = 16
DEVICES_FILENAME = "devices.json"

TOKEN_FIELD_NAMES = frozenset({"token", "device_token", "api_token", "authorization", "secret"})


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def digest(token: str) -> str:
    """SHA-256 hex of a token. Only this value ever reaches the disk."""
    return hashlib.sha256(str(token or "").encode("utf-8")).hexdigest()


def new_device_token() -> str:
    return TOKEN_PREFIX + secrets.token_urlsafe(32)


@dataclass
class PairedDevice:
    device_id: str
    phone_id: str
    name: str
    os_name: str
    token_hash: str
    created_at: str
    last_seen_at: str
    app_version: str = ""
    revoked_at: Optional[str] = None

    def public(self) -> Dict[str, Any]:
        """Everything the console may render — never the digest, never the token."""
        return {
            "device_id": self.device_id,
            "phone_id": self.phone_id,
            "name": self.name,
            "os": self.os_name,
            "app_version": self.app_version,
            "created_at": self.created_at,
            "last_seen_at": self.last_seen_at,
            "revoked": bool(self.revoked_at),
            "revoked_at": self.revoked_at,
        }


class DeviceError(Exception):
    """Credential-store failure carrying the HTTP status the router returns."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = int(status)
        self.code = code
        self.message = message


class DeviceRegistry:
    """Thread-safe, on-disk registry of paired phones."""

    def __init__(self, path: Path, audit: Any = None) -> None:
        self.path = Path(path)
        self.audit = audit
        self._lock = threading.RLock()
        self._devices: Dict[str, PairedDevice] = {}
        self._load()

    # ------------------------------------------------------------------ storage
    def _load(self) -> None:
        if not self.path.exists():
            return
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            # A corrupt credential file must not brick the daemon: start empty and
            # keep the broken file for forensics instead of overwriting it blindly.
            self._log("devices.load_failed", reason=type(exc).__name__)
            return
        items = raw.get("devices") if isinstance(raw, dict) else None
        if not isinstance(items, list):
            return
        for item in items:
            if not isinstance(item, dict):
                continue
            try:
                device = PairedDevice(
                    device_id=str(item["device_id"]),
                    phone_id=str(item["phone_id"]),
                    name=str(item.get("name") or "")[:80],
                    os_name=str(item.get("os") or "")[:40],
                    token_hash=str(item["token_hash"]),
                    created_at=str(item.get("created_at") or utc_now()),
                    last_seen_at=str(item.get("last_seen_at") or item.get("created_at") or utc_now()),
                    app_version=str(item.get("app_version") or "")[:40],
                    revoked_at=(str(item["revoked_at"]) if item.get("revoked_at") else None),
                )
            except KeyError:
                continue
            self._devices[device.device_id] = device

    def _save_locked(self) -> None:
        payload = {
            "version": 1,
            "devices": [asdict(device) for device in self._devices.values()],
        }
        atomic_write_private(
            self.path,
            json.dumps(payload, indent=2, ensure_ascii=False, sort_keys=True) + "\n",
        )

    def _log(self, action: str, **fields: Any) -> None:
        if self.audit is not None:
            try:
                self.audit.append(action, **fields)
            except Exception:  # pragma: no cover - audit must never break pairing
                pass

    # ------------------------------------------------------------------- mutate
    def pair(
        self,
        phone_id: str,
        name: str,
        os_name: str,
        app_version: str = "",
    ) -> Dict[str, Any]:
        """Issue a fresh credential, revoking any previous one for the same phone.

        Returns ``{"device": <public dict>, "token": <plaintext, once>}``. The
        plaintext token is *not* stored anywhere; the caller must hand it to the
        phone in that single response.
        """
        phone = str(phone_id or "").strip()
        if not phone or len(phone) > 128:
            raise DeviceError(400, "invalid_request", "phone_id 非法")
        token = new_device_token()
        now = utc_now()
        device = PairedDevice(
            device_id=secrets.token_hex(8),
            phone_id=phone,
            name=str(name or "JarvisAI Mobile")[:80],
            os_name=str(os_name or "")[:40],
            token_hash=digest(token),
            created_at=now,
            last_seen_at=now,
            app_version=str(app_version or "")[:40],
        )
        with self._lock:
            for existing in self._devices.values():
                if existing.phone_id == phone and existing.revoked_at is None:
                    existing.revoked_at = now
                    self._log(
                        "devices.replaced",
                        device_id=existing.device_id,
                        phone_id=phone,
                    )
            self._devices[device.device_id] = device
            # Bound the file: drop the oldest revoked entries first, then the oldest.
            if len(self._devices) > MAX_DEVICES:
                ordered = sorted(
                    self._devices.values(),
                    key=lambda item: (item.revoked_at is None, item.created_at),
                )
                for victim in ordered[: len(self._devices) - MAX_DEVICES]:
                    self._devices.pop(victim.device_id, None)
            self._save_locked()
        self._log("devices.paired", device_id=device.device_id, phone_id=phone, os=device.os_name)
        return {"device": device.public(), "token": token}

    def verify(self, token: Optional[str]) -> Optional[PairedDevice]:
        """Return the live device for ``token`` or ``None``. Never raises."""
        if not token or not isinstance(token, str):
            return None
        presented = digest(token)
        found: Optional[PairedDevice] = None
        with self._lock:
            for device in self._devices.values():
                # Compare every digest so the loop cost does not depend on which
                # entry matches (a timing oracle on "is this device id valid").
                if hmac.compare_digest(presented, device.token_hash):
                    if device.revoked_at is None:
                        found = device
        return found

    def touch(self, device_id: str) -> None:
        with self._lock:
            device = self._devices.get(str(device_id or ""))
            if device is None:
                return
            device.last_seen_at = utc_now()
            try:
                self._save_locked()
            except OSError:  # pragma: no cover - a full disk must not 500 a request
                pass

    def revoke(self, device_id: str) -> bool:
        with self._lock:
            device = self._devices.get(str(device_id or ""))
            if device is None or device.revoked_at is not None:
                return False
            device.revoked_at = utc_now()
            self._save_locked()
        self._log("devices.revoked", device_id=device.device_id, phone_id=device.phone_id)
        return True

    def revoke_phone(self, phone_id: str) -> int:
        """Revoke every live credential for a phone; used by "断开连接" in the App."""
        revoked = 0
        with self._lock:
            now = utc_now()
            for device in self._devices.values():
                if device.phone_id == str(phone_id or "") and device.revoked_at is None:
                    device.revoked_at = now
                    revoked += 1
            if revoked:
                self._save_locked()
        if revoked:
            self._log("devices.revoked_phone", phone_id=str(phone_id or ""), count=revoked)
        return revoked

    # --------------------------------------------------------------------- read
    def list_devices(self) -> Dict[str, Any]:
        with self._lock:
            items = sorted(
                (device.public() for device in self._devices.values()),
                key=lambda item: item["created_at"],
                reverse=True,
            )
        return {
            "devices": items,
            "count": len(items),
            "active_count": sum(1 for item in items if not item["revoked"]),
        }

    def get(self, device_id: str) -> Optional[PairedDevice]:
        with self._lock:
            return self._devices.get(str(device_id or ""))

    def has_live_device_for(self, phone_id: str) -> bool:
        with self._lock:
            return any(
                device.phone_id == str(phone_id or "") and device.revoked_at is None
                for device in self._devices.values()
            )


__all__ = [
    "DeviceError",
    "DeviceRegistry",
    "PairedDevice",
    "MAX_DEVICES",
    "TOKEN_PREFIX",
    "digest",
    "new_device_token",
]
