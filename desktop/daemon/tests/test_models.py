"""Provider/model registry: masked keys, encrypted storage, key-free export."""
# NOTE: every sk-/ghp_/AIza string in this file is a synthetic fixture
# ("sk-demo-…") used to exercise masking and redaction. None of them is,
# or ever was, a real credential.
from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.errors import BadRequest, Conflict, NotFound
from app.adapters.base import RunOptions
from app.services.model_registry import ModelRegistry

PLAINTEXT_KEY = "sk-demo-0123456789abcdefXYZ"


@pytest.fixture()
def registry(store) -> ModelRegistry:
    return ModelRegistry(store)


def test_starter_catalog_has_no_secrets(registry: ModelRegistry) -> None:
    payload = registry.list_all()
    assert payload["provider_count"] >= 1
    dumped = json.dumps(payload, ensure_ascii=False)
    assert "sk-" not in dumped
    assert "settings_config" not in dumped
    assert all(provider["has_api_key"] is False for provider in payload["providers"])


def test_create_provider_masks_and_encrypts(registry: ModelRegistry, store) -> None:
    provider = registry.create_provider(
        {
            "id": "acme",
            "name": "Acme AI",
            "api_type": "openai",
            "base_url": "https://api.acme.test/v1",
            "api_key": PLAINTEXT_KEY,
        }
    )
    assert provider["has_api_key"] is True
    assert provider["api_key_masked"] == "sk-...fXYZ"
    assert PLAINTEXT_KEY not in json.dumps(provider)

    on_disk = (store.home / "models.json").read_text(encoding="utf-8")
    assert PLAINTEXT_KEY not in on_disk, "API Key 必须以密文落盘"
    assert "enc:v1:" in on_disk
    assert registry.resolve_api_key("acme") == PLAINTEXT_KEY


def test_api_key_env_indirection(registry: ModelRegistry, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ACME_KEY_FOR_TEST", "sk-demo-env-value-9999")
    provider = registry.create_provider(
        {
            "id": "env-provider",
            "name": "Env Provider",
            "api_type": "openai",
            "base_url": "https://env.test/v1",
            "api_key_env": "ACME_KEY_FOR_TEST",
        }
    )
    assert provider["has_api_key"] is True
    assert provider["api_key_masked"] == "sk-...9999"
    assert provider["api_key_env"] == "ACME_KEY_FOR_TEST"
    assert registry.resolve_api_key("env-provider") == "sk-demo-env-value-9999"


def test_provider_validation(registry: ModelRegistry) -> None:
    with pytest.raises(BadRequest):
        registry.create_provider({"name": "No URL"})
    with pytest.raises(BadRequest):
        registry.create_provider({"name": "Bad URL", "base_url": "ftp://x"})
    with pytest.raises(BadRequest):
        registry.create_provider({"name": "Bad Type", "base_url": "https://x", "api_type": "weird"})
    with pytest.raises(BadRequest):
        registry.create_provider(
            {"id": "ok", "name": "Env", "base_url": "https://x", "api_key_env": "not a name"}
        )


def test_provider_update_and_delete_guard(registry: ModelRegistry) -> None:
    registry.create_provider(
        {"id": "guard", "name": "Guard", "api_type": "openai", "base_url": "https://guard.test/v1"}
    )
    model = registry.create_model(
        {"provider_id": "guard", "model_id": "guard-large", "input_cost_per_million": 1.5}
    )
    assert model["display_name"] == "guard-large"

    with pytest.raises(Conflict):
        registry.delete_provider("guard")

    result = registry.delete_provider("guard", cascade=True)
    assert result["cascaded_models"] == 1
    assert registry.list_all()["model_count"] == 0
    with pytest.raises(NotFound):
        registry.delete_provider("guard")


def test_model_crud_and_validation(registry: ModelRegistry) -> None:
    registry.create_provider(
        {"id": "mprov", "name": "M Prov", "api_type": "anthropic", "base_url": "https://m.test"}
    )
    model = registry.create_model(
        {
            "provider_id": "mprov",
            "model_id": "claude-test-1",
            "display_name": "Claude Test",
            "input_cost_per_million": 3.0,
            "output_cost_per_million": 15.0,
            "cache_read_cost_per_million": 0.3,
            "context_window": 200000,
            "reasoning_efforts": ["low", "high"],
            "tags": ["fast", "cheap"],
        }
    )
    assert model["context_window"] == 200000
    assert model["reasoning_efforts"] == ["low", "high"]

    updated = registry.update_model(model["id"], {"enabled": False, "input_cost_per_million": 2.5})
    assert updated["enabled"] is False
    assert updated["input_cost_per_million"] == 2.5

    with pytest.raises(BadRequest):
        registry.create_model({"provider_id": "mprov", "model_id": "x", "reasoning_efforts": ["ultra"]})
    with pytest.raises(BadRequest):
        registry.create_model(
            {"provider_id": "mprov", "model_id": "y", "input_cost_per_million": -1}
        )
    with pytest.raises(NotFound):
        registry.create_model({"provider_id": "ghost", "model_id": "z"})

    assert registry.delete_model(model["id"])["deleted"] is True
    assert registry.list_all()["model_count"] == 0


def test_export_client_config_has_no_keys(registry: ModelRegistry) -> None:
    registry.create_provider(
        {
            "id": "exported",
            "name": "Exported",
            "api_type": "openai",
            "base_url": "https://export.test/v1",
            "api_key": PLAINTEXT_KEY,
        }
    )
    registry.create_model({"provider_id": "exported", "model_id": "exp-model"})
    snapshot = registry.export_client_config()
    dumped = json.dumps(snapshot, ensure_ascii=False)
    assert PLAINTEXT_KEY not in dumped
    assert "api_key_enc" not in dumped
    assert "api_key_masked" not in dumped
    assert snapshot["secret_policy"] == "no_plaintext_keys"
    assert snapshot["schema"] == "jarvis.models.client.v1"
    assert snapshot["providers"][-1]["has_api_key"] is True
    assert snapshot["models"][-1]["model_id"] == "exp-model"


def test_persistence_across_instances(store) -> None:
    first = ModelRegistry(store)
    first.create_provider(
        {"id": "persist", "name": "Persist", "api_type": "openai", "base_url": "https://p.test", "api_key": PLAINTEXT_KEY}
    )
    second = ModelRegistry(store)
    providers = {p["id"]: p for p in second.list_all()["providers"]}
    assert providers["persist"]["has_api_key"] is True
    assert second.resolve_api_key("persist") == PLAINTEXT_KEY


def test_generic_cli_allowlist_accepts_absolute_paths(tmp_path, agent_cli) -> None:
    """Regression: a leading '/' (and a Windows 'C:\\') in the allowlist used to fail."""
    import os
    import sys

    from app.adapters.generic_cli import GenericCliAdapter, _resolve_entry
    from app.adapters.process import IS_WINDOWS

    script = agent_cli(tmp_path / "agent")
    assert _resolve_entry(str(script)) == str(script)
    assert _resolve_entry("../bin/sh") is None
    if IS_WINDOWS:
        # Windows has no /bin/echo; the absolute-path acceptance is proven with the
        # interpreter that is guaranteed to exist on this machine.
        assert _resolve_entry(sys.executable) == sys.executable
    else:
        assert _resolve_entry("/bin/echo") == "/bin/echo"

    os.environ["JARVIS_DESKTOP_GENERIC_ALLOWLIST"] = str(script)
    try:
        adapter = GenericCliAdapter()
        info = adapter.discover()
        assert info.available is True
        assert info.status == "ready"
        assert adapter.build_command("prompt", str(tmp_path), RunOptions()) == [str(script), "prompt"]
    finally:
        os.environ.pop("JARVIS_DESKTOP_GENERIC_ALLOWLIST", None)


def test_generic_cli_disabled_without_allowlist() -> None:
    import os

    from app.adapters.generic_cli import GenericCliAdapter

    os.environ.pop("JARVIS_DESKTOP_GENERIC_ALLOWLIST", None)
    info = GenericCliAdapter().discover()
    assert info.available is False
    assert info.status == "disabled"


def test_generic_cli_selects_allowlisted_binary(tmp_path, agent_cli) -> None:
    """Multi-entry allowlist: adapter_options.binary picks one; others are refused."""
    import os
    import sys

    from app.adapters.base import AdapterError, RunOptions
    from app.adapters.generic_cli import GenericCliAdapter
    from app.adapters.process import IS_WINDOWS

    first = agent_cli(tmp_path / "first-agent")
    second = agent_cli(tmp_path / "second-agent")

    os.environ["JARVIS_DESKTOP_GENERIC_ALLOWLIST"] = f"{first},{second}"
    try:
        adapter = GenericCliAdapter()
        assert adapter.build_command("p", str(tmp_path), RunOptions()) == [str(first), "p"]
        assert adapter.build_command("p", str(tmp_path), RunOptions(extra={"binary": str(second)})) == [
            str(second),
            "p",
        ]
        # A real binary that is *not* allowlisted must be refused on every platform.
        outsider = sys.executable if IS_WINDOWS else "/bin/rm"
        with pytest.raises(AdapterError) as excinfo:
            adapter.build_command("p", str(tmp_path), RunOptions(extra={"binary": outsider}))
        assert excinfo.value.status == 403
        assert excinfo.value.code == "binary_not_allowed"
    finally:
        os.environ.pop("JARVIS_DESKTOP_GENERIC_ALLOWLIST", None)


def test_generic_cli_start_keeps_selected_binary(monkeypatch, tmp_path, agent_cli) -> None:
    """BaseAdapter.start must not rewrite an absolute argv[0] back to the first entry."""
    import os
    import subprocess

    from app.adapters import process as process_mod
    from app.adapters.base import RunOptions
    from app.adapters.generic_cli import GenericCliAdapter

    first = agent_cli(tmp_path / "first-agent")
    second = agent_cli(tmp_path / "second-agent")
    os.environ["JARVIS_DESKTOP_GENERIC_ALLOWLIST"] = f"{first},{second}"
    captured = {}

    def fake_popen(argv, **kwargs):
        captured["argv"] = argv
        captured["kwargs"] = kwargs

        class Dummy:
            pid = 1

        return Dummy()

    monkeypatch.setattr(subprocess, "Popen", fake_popen)
    try:
        adapter = GenericCliAdapter()
        adapter.start("30", str(tmp_path), RunOptions(extra={"binary": str(second)}))
        assert captured["argv"][0] == str(second), captured["argv"]
        assert captured["argv"][1] == "30"
        # Own process group on both platforms, never a shell.
        if process_mod.IS_WINDOWS:
            flags = captured["kwargs"]["creationflags"]
            assert flags & getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0x200)
            # The daemon owns no console, so children must not open one either.
            assert flags & getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
            assert "start_new_session" not in captured["kwargs"]
        else:
            assert captured["kwargs"]["start_new_session"] is True
        assert captured["kwargs"].get("shell") is None
        # UTF-8 is forced for children so a GBK console cannot break them.
        assert captured["kwargs"]["env"]["PYTHONIOENCODING"] == "utf-8"
    finally:
        os.environ.pop("JARVIS_DESKTOP_GENERIC_ALLOWLIST", None)


def test_device_sync_bidirectional_merge_and_console_redaction(
    registry: ModelRegistry,
) -> None:
    # 桌面端先创建一个 Provider（带 Key）和 Model
    registry.create_provider(
        {
            "id": "desktop-prov",
            "name": "Desktop OpenAI",
            "api_type": "openai",
            "base_url": "https://api.openai.com/v1",
            "api_key": PLAINTEXT_KEY,
        }
    )
    registry.create_model(
        {
            "id": "desktop-m1",
            "provider_id": "desktop-prov",
            "model_id": "gpt-4o",
            "display_name": "GPT-4o",
        }
    )

    # 手机端上报自己新建的 Provider（带 Key）与 Model
    mobile_key = "sk-demo-mobile-secret-7788"
    sync_res = registry.device_sync(
        {
            "providers": [
                {
                    "id": "mobile-prov",
                    "name": "Mobile DeepSeek",
                    "api_type": "openai",
                    "base_url": "https://api.deepseek.com/v1",
                    "enabled": True,
                    "updated_at": "2026-12-04T10:00:00Z",
                    "api_key": mobile_key,
                }
            ],
            "models": [
                {
                    "id": "mobile-m1",
                    "provider_id": "mobile-prov",
                    "model_id": "deepseek-chat",
                    "display_name": "DeepSeek Chat",
                    "enabled": True,
                    "updated_at": "2026-12-04T10:00:00Z",
                }
            ],
        }
    )

    out_providers = {p["id"]: p for p in sync_res["providers"]}
    out_models = {m["id"]: m for m in sync_res["models"]}
    assert out_providers["mobile-prov"]["source"] == "mobile"
    assert out_providers["desktop-prov"]["api_key"] == PLAINTEXT_KEY
    assert out_models["desktop-m1"]["model_id"] == "gpt-4o"
    assert out_models["mobile-m1"]["source"] == "mobile"
    assert registry.resolve_api_key("mobile-prov") == mobile_key

    # 控制台读取接口 list_all() 绝不泄露任何明文 Key
    console_payload = json.dumps(registry.list_all(), ensure_ascii=False)
    assert PLAINTEXT_KEY not in console_payload
    assert mobile_key not in console_payload


def test_device_sync_lww_and_soft_delete(registry: ModelRegistry) -> None:
    registry.create_provider(
        {
            "id": "shared-prov",
            "name": "Desktop Name",
            "api_type": "openai",
            "base_url": "https://shared.test/v1",
        }
    )
    registry.create_model(
        {
            "id": "shared-m1",
            "provider_id": "shared-prov",
            "model_id": "m-old",
            "display_name": "Old Model",
        }
    )

    # 手机端较旧的时间戳不应覆盖桌面端
    res1 = registry.device_sync(
        {
            "providers": [
                {
                    "id": "shared-prov",
                    "name": "Stale Mobile Name",
                    "api_type": "openai",
                    "base_url": "https://shared.test/v1",
                    "updated_at": "2020-01-01T00:00:00Z",
                }
            ],
            "models": [
                {
                    "id": "shared-m1",
                    "provider_id": "shared-prov",
                    "model_id": "m-stale",
                    "display_name": "Stale",
                    "updated_at": "2020-01-01T00:00:00Z",
                }
            ],
        }
    )
    assert {p["id"]: p for p in res1["providers"]}["shared-prov"]["name"] == "Desktop Name"
    assert {m["id"]: m for m in res1["models"]}["shared-m1"]["model_id"] == "m-old"

    # 手机端较新的软删除应同步到桌面端
    registry.device_sync(
        {
            "models": [
                {
                    "id": "shared-m1",
                    "provider_id": "shared-prov",
                    "deleted_at": "2099-01-01T00:00:00Z",
                    "updated_at": "2099-01-01T00:00:00Z",
                }
            ]
        }
    )
    assert registry.list_all()["model_count"] == 0

    # 桌面端删除 Provider 后，sync 响应包含 deleted_at 通知手机删除
    registry.delete_provider("shared-prov")
    res2 = registry.device_sync({"providers": [], "models": []})
    shared_out = {p["id"]: p for p in res2["providers"]}["shared-prov"]
    assert shared_out["deleted_at"] is not None
    assert "api_key" not in shared_out


def test_http_device_sync_auth_and_audit_redaction(store, home: Path) -> None:
    from fastapi.testclient import TestClient

    from app.container import DesktopApp
    from app.main import create_app

    desktop = DesktopApp(store)
    app = create_app(store, desktop=desktop)
    console_headers = {"Authorization": f"Bearer {store.config.api_token}"}

    with TestClient(app) as client:
        watch = client.post(
            "/api/v1/discovery/announce",
            json={"phone_id": "phone-test-1", "device_name": "Test iPhone", "os": "ios"},
        ).json()["watch_token"]
        pair = client.post(
            "/api/v1/discovery/pair",
            headers=console_headers,
            json={"phone_id": "phone-test-1"},
        ).json()
        approved = client.post(
            "/api/v1/pairing/respond",
            json={
                "watch_token": watch,
                "pair_id": pair["pair_id"],
                "code": pair["code"],
                "decision": "approve",
                "phone_id": "phone-test-1",
                "os": "ios",
            },
        ).json()
        device_headers = {"Authorization": f"Bearer {approved['token']}"}

        assert client.post("/api/v1/models/device-sync", json={}).status_code == 401

        sync_resp = client.post(
            "/api/v1/models/device-sync",
            headers=device_headers,
            json={
                "providers": [
                    {
                        "id": "phone-gemini",
                        "name": "Phone Gemini",
                        "api_type": "gemini",
                        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai",
                        "api_key": PLAINTEXT_KEY,
                        "updated_at": "2026-12-04T12:00:00Z",
                    }
                ],
                "models": [
                    {
                        "id": "phone-gemini-flash",
                        "provider_id": "phone-gemini",
                        "model_id": "gemini-2.5-flash",
                        "display_name": "Gemini Flash",
                        "updated_at": "2026-12-04T12:00:00Z",
                    }
                ],
            },
        )
        assert sync_resp.status_code == 200
        body = sync_resp.json()
        assert body["version"] >= 2

        console_resp = client.get("/api/v1/models", headers=console_headers)
        assert console_resp.status_code == 200
        assert PLAINTEXT_KEY not in console_resp.text

    audit_path = home / "audit.log"
    if audit_path.exists():
        assert PLAINTEXT_KEY not in audit_path.read_text(encoding="utf-8")
