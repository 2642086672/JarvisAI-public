"""Initial user memory import tests."""
import json
from pathlib import Path

from app.services.initial_import import run_import

DATA_FILE = Path(__file__).resolve().parents[1] / "app" / "data" / "initial_memories.json"


def _document():
    return json.loads(DATA_FILE.read_text(encoding="utf-8"))


def test_import_creates_source_and_memories(manager):
    result = run_import(manager, _document())
    assert result["total"] == 29
    # Two entries overlap the SEMANTIC work facts and are skipped as similar.
    assert result["imported"] == 27
    assert result["skipped_similar"] == 2
    assert result["skipped_identical"] == 0
    assert result["source_type"] == "IMPORT"
    assert result["source_name"] == "ChatGPT 历史长期记忆整理"

    from app.services.memory_service import MemoryService

    records, total = MemoryService(manager).list(page_size=1000)
    assert total == 27
    assert result["by_type"]["PROFILE"] == 7
    assert result["by_type"]["SEMANTIC"] == 10
    assert result["by_type"]["PROJECT"] == 10


def test_import_is_idempotent(manager):
    document = _document()
    first = run_import(manager, document)
    second = run_import(manager, document)
    assert first["imported"] == 27
    assert second["imported"] == 0
    assert second["skipped_identical"] == 27

    from app.services.memory_service import MemoryService

    assert MemoryService(manager).list(page_size=1000)[1] == 27


def test_dry_run_writes_nothing(manager):
    result = run_import(manager, _document(), dry_run=True)
    assert result["dry_run"] is True
    assert result["imported"] == 27

    from app.services.memory_service import MemoryService

    assert MemoryService(manager).list(page_size=1000)[1] == 0


def test_import_records_source_and_metadata(manager):
    run_import(manager, _document())
    from app.services.memory_service import MemoryService

    records, _ = MemoryService(manager).list(page_size=1000)
    for record in records:
        assert record.source_id is not None
        assert record.status == "ACTIVE"
        metadata = json.loads(record.metadata_json or "{}")
        assert metadata["initial_import"] is True
        assert metadata["content_hash"]
        assert "pending_confirmation" in metadata


def test_imported_memories_are_searchable(manager):
    run_import(manager, _document())
    from app.services.memory_service import MemoryService

    service = MemoryService(manager)
    results, total = service.search(query="舟山")
    assert total >= 1
    results, total = service.search(query="JarvisAI")
    assert total >= 1


def test_no_sensitive_content_is_imported(manager):
    run_import(manager, _document())
    from app.core.sensitive import contains_sensitive
    from app.services.memory_service import MemoryService

    records, _ = MemoryService(manager).list(page_size=1000)
    for record in records:
        assert not contains_sensitive(record.content), record.content
        assert not contains_sensitive(record.summary or ""), record.summary


def test_near_duplicate_is_skipped(manager):
    document = _document()
    run_import(manager, document)
    tampered = _document()
    tampered["memories"] = [
        {
            "memory_type": "SEMANTIC",
            "content": "用户从事物流快运行业。",
            "summary": "行业",
            "importance": 7.0,
            "confidence": 0.9,
        }
    ]
    result = run_import(manager, tampered)
    assert result["imported"] == 0
    assert result["skipped_similar"] + result["skipped_identical"] == 1
