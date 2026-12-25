"""Phase 1, item 6: when a summary cannot be made, the summary already saved is kept (never replaced by a placeholder)."""
import asyncio
from types import SimpleNamespace

import pytest

from backend.app.core.database import SessionLocal
from backend.app.llm.client import llm_client
from backend.app.memory.manager import memory_manager
from backend.app.models.db_models import Conversation, ConversationSummary, Message


def _run(coro):
    return asyncio.new_event_loop().run_until_complete(coro)


def _chat_with_messages(client, user, memory_type, n=6):
    conv = client.post("/api/conversations", headers=user["headers"], json={"memory_type": memory_type}).json()
    db = SessionLocal()
    try:
        for i in range(n):
            db.add(Message(conversation_id=conv["id"], role="user" if i % 2 == 0 else "assistant", content=f"message {i}", token_count=3))
        db.commit()
    finally:
        db.close()
    return conv


def _summarizer(monkeypatch, answer):
    async def fake(current_summary, new_messages):
        return answer
    monkeypatch.setattr(llm_client, "summarize_conversation", fake)


def _stored_summary(conv_id):
    db = SessionLocal()
    try:
        row = db.query(ConversationSummary).filter(ConversationSummary.conversation_id == conv_id).first()
        return row.summary_text if row else None
    finally:
        db.close()


# ---- the helper model call itself
class _Boom:
    async def ainvoke(self, messages):
        raise RuntimeError("provider down")


class _Empty:
    async def ainvoke(self, messages):
        return SimpleNamespace(content="   ", usage_metadata=None)


@pytest.mark.parametrize("utility", [None, _Boom(), _Empty()])
def test_no_summary_comes_back_as_none_not_as_a_placeholder(monkeypatch, utility):
    monkeypatch.setattr(llm_client, "_utility_llm", utility)
    assert _run(llm_client.summarize_conversation("old", [SimpleNamespace(role="user", content="hi")])) is None


# ---- summary memory (every N messages)
def test_a_failed_summary_keeps_the_old_one_and_reports_the_failure(client, user, monkeypatch):
    conv = _chat_with_messages(client, user, "summary")
    _summarizer(monkeypatch, "REAL SUMMARY")
    db = SessionLocal()
    try:
        c = db.query(Conversation).filter(Conversation.id == conv["id"]).one()
        assert _run(memory_manager.update(c, "u", "a", "m1", db))["summarized"] is True
        assert _stored_summary(conv["id"]) == "REAL SUMMARY"
        _summarizer(monkeypatch, None)
        with pytest.raises(RuntimeError):  # the turn then shows "failed" in the Remember step
            _run(memory_manager.update(c, "u", "a", "m2", db))
    finally:
        db.close()
    assert _stored_summary(conv["id"]) == "REAL SUMMARY"


def test_a_failed_first_summary_saves_nothing(client, user, monkeypatch):
    conv = _chat_with_messages(client, user, "summary")
    _summarizer(monkeypatch, None)
    db = SessionLocal()
    try:
        c = db.query(Conversation).filter(Conversation.id == conv["id"]).one()
        with pytest.raises(RuntimeError):
            _run(memory_manager.update(c, "u", "a", "m1", db))
    finally:
        db.close()
    assert _stored_summary(conv["id"]) is None


def test_hybrid_lists_the_summary_as_failed_and_keeps_the_rest(client, user, monkeypatch):
    conv = _chat_with_messages(client, user, "hybrid")

    async def fake_extract(user_message, user_name=""):
        return {"entities": [{"name": "Alice Johnson", "type": "person", "description": "manager"}], "triples": []}
    monkeypatch.setattr(llm_client, "extract_entities_and_triples", fake_extract)
    _summarizer(monkeypatch, None)
    db = SessionLocal()
    try:
        c = db.query(Conversation).filter(Conversation.id == conv["id"]).one()
        result = _run(memory_manager.update(c, "Alice Johnson is my manager", "ok", "m1", db))
    finally:
        db.close()
    assert result["failed"] == ["summary"] and "summary" not in result and result["entity"]["new_entities"] == 1


# ---- switching memory type
def test_switching_keeps_the_old_recap_when_a_new_one_cannot_be_made(client, user, monkeypatch):
    conv = _chat_with_messages(client, user, "buffer")
    _summarizer(monkeypatch, "RECAP ONE")
    assert client.patch(f"/api/conversations/{conv['id']}", headers=user["headers"], json={"memory_type": "entity"}).json()["pre_switch_summary"] == "RECAP ONE"
    _summarizer(monkeypatch, None)
    r = client.patch(f"/api/conversations/{conv['id']}", headers=user["headers"], json={"memory_type": "kg"})
    assert r.status_code == 200 and r.json()["memory_type"] == "kg"  # the switch itself still happens
    assert r.json()["pre_switch_summary"] == "RECAP ONE"


def test_switching_a_chat_with_no_recap_and_no_helper_leaves_it_empty_not_made_up(client, user, monkeypatch):
    conv = _chat_with_messages(client, user, "buffer")
    _summarizer(monkeypatch, None)
    r = client.patch(f"/api/conversations/{conv['id']}", headers=user["headers"], json={"memory_type": "summary"})
    assert r.json()["memory_type"] == "summary" and not r.json()["pre_switch_summary"]


def test_manager_reports_that_the_recap_failed(client, user, monkeypatch):
    conv = _chat_with_messages(client, user, "buffer")
    _summarizer(monkeypatch, None)
    db = SessionLocal()
    try:
        out = _run(memory_manager.switch_memory_type(conv["id"], "entity", db))
    finally:
        db.close()
    assert out["summary_failed"] is True


# ---- the "regenerate summary" button
def test_regenerate_fails_loudly_and_leaves_the_saved_summary(client, user, monkeypatch):
    conv = _chat_with_messages(client, user, "summary")
    url = f"/api/conversations/{conv['id']}/memory/summary/regenerate"
    _summarizer(monkeypatch, "GOOD ONE")
    assert client.post(url, headers=user["headers"]).json()["summary"] == "GOOD ONE"
    _summarizer(monkeypatch, None)
    r = client.post(url, headers=user["headers"])
    assert r.status_code == 502 and "unchanged" in r.json()["detail"]
    assert _stored_summary(conv["id"]) == "GOOD ONE"


# ---- the switch tells the page when the recap failed, and why (fixed words only)
def test_patch_says_when_the_recap_failed_and_that_no_groq_key_is_the_reason(client, user, monkeypatch):
    from backend.app.core.config import settings
    conv = _chat_with_messages(client, user, "buffer")
    _summarizer(monkeypatch, None)
    monkeypatch.setattr(settings, "GROQ_API_KEY", "")
    r = client.patch(f"/api/conversations/{conv['id']}", headers=user["headers"], json={"memory_type": "entity"})
    assert r.status_code == 200 and r.json()["memory_type"] == "entity"
    assert r.json()["summary_failed"] is True and r.json()["summary_failed_reason"] == "no_key"


def test_patch_reports_a_plain_error_when_a_key_is_set_but_the_helper_did_not_answer(client, user, monkeypatch):
    from backend.app.core.config import settings
    conv = _chat_with_messages(client, user, "buffer")
    _summarizer(monkeypatch, None)
    monkeypatch.setattr(settings, "GROQ_API_KEY", "gsk_FAKE-KEY-VALUE")
    r = client.patch(f"/api/conversations/{conv['id']}", headers=user["headers"], json={"memory_type": "entity"})
    assert r.json()["summary_failed"] is True and r.json()["summary_failed_reason"] == "error"
    assert "gsk_FAKE" not in r.text  # the key never appears in a response


def test_patch_does_not_flag_a_good_switch_or_a_rename(client, user, monkeypatch):
    conv = _chat_with_messages(client, user, "buffer")
    _summarizer(monkeypatch, "A RECAP")
    r = client.patch(f"/api/conversations/{conv['id']}", headers=user["headers"], json={"memory_type": "kg"})
    assert r.json()["summary_failed"] is False and r.json()["summary_failed_reason"] is None
    r = client.patch(f"/api/conversations/{conv['id']}", headers=user["headers"], json={"title": "New name"})
    assert r.json()["summary_failed"] is False
