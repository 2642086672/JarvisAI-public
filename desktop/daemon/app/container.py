"""Process-wide wiring: one object holds every service the routers need."""
from __future__ import annotations

from typing import Any, Optional

from .adapters.registry import AdapterRegistry
from .audit import AuditLog
from .config import ConfigStore
from .services.bridge_engine import BridgeEngine
from .services.devices import DEVICES_FILENAME, DeviceRegistry
from .services.discovery import DiscoveryService
from .services.embedded_jme import EmbeddedJme
from .services.jme_proxy import JmeProxy
from .services.model_registry import ModelRegistry
from .services.pairing import PairingService
from .services.sessions import SESSIONS_FILENAME, SessionStore
from .sysinfo import platform_label, platform_name, runtime_info


class DesktopApp:
    """Service container stored on ``app.state.desktop``."""

    def __init__(
        self,
        store: Optional[ConfigStore] = None,
        *,
        registry: Optional[AdapterRegistry] = None,
        jme_transport: Any = None,
        jme_store: Optional[EmbeddedJme] = None,
    ) -> None:
        self.store = store or ConfigStore()
        self.audit = AuditLog(self.store.audit_path)
        self.registry = registry or AdapterRegistry()
        self.jme = JmeProxy(self.store, transport=jme_transport)
        #V2-UNIFIED: the embedded store is the default memory backend. The proxy
        # above stays for operators who point ``jme_base_url`` at a real JME.
        self.jme_store = jme_store or EmbeddedJme(
            self.store.home / "jme" / "embedded.db", audit=self.audit
        )
        self.models = ModelRegistry(self.store)
        self.engine = BridgeEngine(self.store, self.registry, audit=self.audit, models=self.models)
        self.pairing = PairingService(audit=self.audit)
        #V2-UNIFIED module C: LAN discovery + desktop-initiated pairing. The
        # device registry holds the credentials those pairings mint; it is the
        # only place a phone's token is ever materialised, and only as a digest.
        self.devices = DeviceRegistry(self.store.home / DEVICES_FILENAME, audit=self.audit)
        self.discovery = DiscoveryService(audit=self.audit)
        #V2-UNIFIED module D: remote-agent conversations. Kept out of the JME on
        # purpose — a chat transcript is transport state, not long-term memory.
        self.sessions = SessionStore(self.store.home / SESSIONS_FILENAME)

    # ------------------------------------------------------------------ helpers
    @property
    def config(self):
        return self.store.config

    def pending_sync_count(self) -> int:
        """Records the phone has not pulled yet (0 when unknown, never invented)."""
        try:
            return self.jme_store.pending_sync_count()
        except Exception:
            return 0

    def helath_snapshot(self) -> dict:  # pragma: no cover - alias safety net
        return self.health_snapshot()

    def health_snapshot(self) -> dict:
        from . import __version__

        apps = self.registry.discover()
        try:
            jme_status = self.jme_store.status()
            jme_connected = bool(jme_status.get("connected", False))
            jme_backend = str(jme_status.get("backend") or "embedded")
            jme_memory_count = int(jme_status.get("memory_count") or 0)
        except Exception:
            jme_connected = False
            jme_backend = "embedded"
            jme_memory_count = 0
        return {
            "status": "ok",
            "version": __version__,
            "platform": platform_name(),
            "platform_label": platform_label(),
            "runtime": runtime_info(),
            "node_id": self.store.config.node_id,
            "device_name": self.store.config.device_name,
            "jme_connected": jme_connected,
            "jme_backend": jme_backend,
            "jme_memory_count": jme_memory_count,
            "cc_switch_available": self.cc_switch_available(),
            "paired_devices": self.paired_device_count(),
            "detected_apps": [
                {
                    "name": info.name,
                    "label": info.label,
                    "available": info.available,
                    "version": info.version,
                    "status": info.status,
                }
                for info in apps
            ],
            "listen": {
                "host": self.store.config.listen_host,
                "port": self.store.config.listen_port,
            },
        }

    def paired_device_count(self) -> int:
        """Live (non-revoked) phone credentials; 0 when the file is unreadable."""
        try:
            return int(self.devices.list_devices()["active_count"])
        except Exception:
            return 0

    def cc_switch_available(self) -> bool:
        from .services.cc_switch import resolve_db_path

        path = resolve_db_path(self.store.config.cc_switch_db_path)
        try:
            return path.is_file()
        except OSError:
            return False

    def shutdown(self) -> None:
        try:
            self.engine.shutdown()
        except Exception:
            pass
