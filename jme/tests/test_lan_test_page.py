"""Tests for the controlled LAN test page and its auth client."""
import re

import pytest

from app.config import Settings

DISTINCT_TOKEN = "page-test-token-do-not-leak-0123456789"


def _lan_settings(tmp_path, **overrides):
    base = dict(
        env="test",
        data_dir=tmp_path / "lan-data",
        api_token=DISTINCT_TOKEN,
        database_url=f"sqlite+pysqlite:///{(tmp_path / 'lan-data' / 'jme.db').as_posix()}",
        llm_budget_cny=0.0,
        lan_test=True,
        host="0.0.0.0",
    )
    base.update(overrides)
    return Settings(**base)


@pytest.fixture()
def lan_client(tmp_path, settings):
    from app.database.connection import DatabaseManager
    from app.database.migrations import initialize_database
    from app.main import create_app

    lan = _lan_settings(tmp_path)
    manager = DatabaseManager(lan)
    initialize_database(manager)
    application = create_app(lan, manager=manager)
    from fastapi.testclient import TestClient

    with TestClient(application) as test_client:
        yield test_client, lan
    manager.dispose()


def test_page_served_only_in_lan_mode(lan_client):
    client, _ = lan_client
    resp = client.get("/api-test")
    assert resp.status_code == 200
    assert "JME 真机测试" in resp.text


def test_page_absent_without_lan_mode(client):
    assert client.get("/api-test").status_code == 404


def test_page_uses_a_single_unified_api_client(lan_client):
    client, _ = lan_client
    html = client.get("/api-test").text
    assert "async function apiFetch(" in html
    # Every authenticated call must go through the wrapper.
    assert html.count("apiFetch(") >= 6
    # The raw fetch call must not carry the token itself.
    assert "'X-API-Token': token()" not in html


def test_page_keeps_token_in_memory_only(lan_client):
    client, _ = lan_client
    html = client.get("/api-test").text
    for forbidden in ("localStorage", "sessionStorage", "document.cookie", "indexedDB"):
        assert forbidden not in html
    assert "const TokenState" in html


def test_page_never_contains_the_real_token(lan_client):
    client, lan = lan_client
    html = client.get("/api-test").text
    assert lan.api_token not in html
    assert DISTINCT_TOKEN not in html


def test_page_surfaces_401_explicitly(lan_client):
    client, _ = lan_client
    html = client.get("/api-test").text
    assert "身份验证失败" in html
    assert "showBanner" in html
    # A 401 must not be silently turned into an empty list.
    assert "response.status === 401" in html
    assert "data.meta.total : 0" in html


def test_page_reload_requires_token_again(lan_client):
    """No persistence means a fresh page load starts with an empty token."""
    client, _ = lan_client
    html = client.get("/api-test").text
    # State is a plain in-memory object initialised to an empty string.
    assert "value: ''" in html
    assert "localStorage" not in html


def test_lan_page_does_not_weaken_api_auth(lan_client):
    client, _ = lan_client
    assert client.get("/api/v1/memories").status_code == 401
    assert (
        client.get(
            "/api/v1/memories", headers={"X-API-Token": "wrong"}
        ).status_code
        == 401
    )
    assert (
        client.get(
            "/api/v1/memories", headers={"X-API-Token": DISTINCT_TOKEN}
        ).status_code
        == 200
    )
