import json

import pytest

from backend.app.core.config import settings
from backend.app.core.context_manager import count_tokens
from backend.app.core.database import SessionLocal
from backend.app.llm.client import llm_client
from backend.app.memory.hybrid import SHARES, shrink, split_budget
from backend.app.memory.manager import memory_manager
from backend.app.models.db_models import Conversation, ConversationSummary, Entity, EntityHistory, KGTriple, Message


# ---------- pure helpers ----------
def test_the_shares_add_up_to_the_whole_budget():
    assert round(sum(f for _, f in SHARES), 6) == 1.0


def test_short_blocks_give_their_unused_share_to_the_long_one():
    grant = split_budget({"summary": 50, "entity": 100, "kg": 2000}, 1000)
    assert grant["summary"] == 50 and grant["entity"] == 100
    assert grant["kg"] == 850  # everything the other two left over
    assert sum(grant.values()) <= 1000


def test_when_everything_fits_everyone_gets_what_they_need():
    assert split_budget({"summary": 10, "entity": 20, "kg": 30}, 1000) == {"summary": 10, "entity": 20, "kg": 30}


def test_when_everything_is_long_each_gets_its_share_and_the_total_is_respected():
    grant = split_budget({"summary": 5000, "entity": 5000, "kg": 5000}, 1000)
    assert grant == {"summary": 300, "entity": 350, "kg": 350}


def test_shrink_keeps_the_title_and_drops_the_last_lines_of_a_list():
    text = "[TITLE]\n" + "\n".join(f"- line number {i} with some words" for i in range(40))
    out = shrink(text, 60)
    assert out.startswith("[TITLE]\n- line number 0") and count_tokens(out) <= 60
    assert "line number 39" not in out


def test_shrink_keeps_the_newest_part_of_a_summary_when_asked():
    text = "[SUMMARY]\n" + " ".join(f"word{i}" for i in range(300))
    out = shrink(text, 40, keep_end=True)
    assert out.startswith("[SUMMARY]\n…") and "word299" in out and "word0 " not in out
    assert count_tokens(out) <= 40


def test_shrink_leaves_a_text_that_fits_alone_and_gives_nothing_for_no_budget():
    assert shrink("[T]\n- a", 100) == "[T]\n- a"
    assert shrink("[T]\n- a lot of text here", 0) == ""


# ---------- context ----------
def _hybrid_chat(client, user):
    return client.post("/api/conversations", headers=user["headers"], json={"title": "h", "memory_type": "hybrid"}).json()


def _fill_memory(conv_id):
    db = SessionLocal()
    try:
        m = Message(conversation_id=conv_id, role="user", content="q", token_count=1)
        db.add(m)
        db.flush()
        db.add(ConversationSummary(conversation_id=conv_id, summary_text="We planned the Falcon launch.", last_summarized_message_id=m.id))
        e = Entity(conversation_id=conv_id, name="Alice", entity_type="person", description="leads Falcon", message_count=1)
        db.add(e)
        db.add(KGTriple(conversation_id=conv_id, subject="Alice", predicate="leads", object="Falcon", source_message_id=m.id))
        db.commit()
    finally:
        db.close()


def test_the_prompt_gets_the_summary_the_entities_and_the_graph(client, user):
    conv = _hybrid_chat(client, user)
    _fill_memory(conv["id"])
    db = SessionLocal()
    try:
        c = db.query(Conversation).filter(Conversation.id == conv["id"]).one()
        ctx = memory_manager.get_context(c, "Tell me about Alice", db)
    finally:
        db.close()
    assert "[CONVERSATION SUMMARY SO FAR]" in ctx and "Falcon launch" in ctx
    assert "[REMEMBERED NOTES]" in ctx and "Alice (person)" in ctx
    assert "[KNOWLEDGE GRAPH RELATIONAL CONTEXT]" in ctx and "(Alice) --[leads]--> (Falcon)" in ctx


def test_the_context_never_exceeds_the_memory_budget(client, user, monkeypatch):
    conv = _hybrid_chat(client, user)
    _fill_memory(conv["id"])
    db = SessionLocal()
    try:
        for i in range(60):
            db.add(KGTriple(conversation_id=conv["id"], subject=f"Person{i}", predicate="knows", object=f"Thing{i} with a long name", source_message_id=None))
            db.add(Entity(conversation_id=conv["id"], name=f"Entity{i}", entity_type="other", description="a fairly long description " * 6, message_count=1))
        db.commit()
        monkeypatch.setattr(settings, "MEMORY_BUDGET", 200)
        c = db.query(Conversation).filter(Conversation.id == conv["id"]).one()
        ctx = memory_manager.get_context(c, "Tell me about Entity1 and Person2 and Alice", db)
    finally:
        db.close()
    assert 0 < count_tokens(ctx) <= 200 + 4  # the blank lines between the blocks are not counted in the blocks
    assert "[CONVERSATION SUMMARY SO FAR]" in ctx  # the summary is small, so it is never squeezed out


def test_an_empty_hybrid_chat_has_no_memory_block(client, user):
    conv = _hybrid_chat(client, user)
    db = SessionLocal()
    try:
        c = db.query(Conversation).filter(Conversation.id == conv["id"]).one()
        assert memory_manager.get_context(c, "hello", db) == ""
    finally:
        db.close()


# ---------- updating ----------
class Calls:
    extraction = 0


def _fake_llm(monkeypatch, extraction=None):
    Calls.extraction = 0
    data = extraction or {
        "entities": [{"name": "Alice Johnson", "type": "person", "description": "manager"}],
        "triples": [{"subject": "Alice Johnson", "predicate": "leads", "object": "Falcon"}],
    }

    async def fake_extract(user_message, user_name=""):
        Calls.extraction += 1
        return data

    async def fake_summarize(current_summary, new_messages):
        return "a summary"

    monkeypatch.setattr(llm_client, "extract_entities_and_triples", fake_extract)
    monkeypatch.setattr(llm_client, "summarize_conversation", fake_summarize)


def test_a_turn_stores_entities_and_graph_from_one_extraction_call(client, user, monkeypatch):
    conv = _hybrid_chat(client, user)
    _fake_llm(monkeypatch)

    async def fake_chat(messages, temperature=0.7):
        yield "Noted."
    monkeypatch.setattr(llm_client, "astream_chat", fake_chat)
    with client.stream("POST", f"/api/conversations/{conv['id']}/messages", headers=user["headers"], json={"content": "Alice Johnson leads Falcon"}) as r:
        events = [json.loads(line[5:]) for line in r.iter_lines() if line.startswith("data:")]
    assert events[-1]["type"] == "done" and "error" not in events[-1]
    assert Calls.extraction == 1  # one call feeds both the entity and the graph memory
    learned = client.get(f"/api/conversations/{conv['id']}/memory/learned", headers=user["headers"]).json()
    assert sorted((i["kind"], i["text"]) for i in learned) == [("entity", "Alice Johnson"), ("fact", "Alice Johnson leads Falcon")]
    result = events[-1]["data"]["memory_update"]
    assert result["memory_type"] == "hybrid" and "entity" in result and "kg" in result and "failed" not in result


def test_a_failing_part_does_not_stop_the_others(client, user, monkeypatch):
    conv = _hybrid_chat(client, user)
    _fake_llm(monkeypatch)
    kg = memory_manager.get_memory_strategy("kg")

    async def broken(**kwargs):
        raise RuntimeError("graph store down")
    monkeypatch.setattr(kg, "update_memory", broken)
    hybrid = memory_manager.get_memory_strategy("hybrid")
    import asyncio
    db = SessionLocal()
    try:
        m = Message(conversation_id=conv["id"], role="user", content="hi", token_count=1)
        db.add(m)
        db.commit()
        result = asyncio.run(hybrid.update_memory(conv["id"], "Alice Johnson leads Falcon", "ok", m.id, db))
        assert result["failed"] == ["kg"] and "entity" in result
        assert db.query(Entity).filter(Entity.conversation_id == conv["id"], Entity.name == "Alice Johnson").count() == 1
        assert db.query(EntityHistory).count() >= 1
    finally:
        db.close()


def test_if_the_facts_cannot_be_stored_the_turn_reports_a_memory_error(client, user, monkeypatch):
    conv = _hybrid_chat(client, user)

    async def boom(user_message, user_name=""):
        raise RuntimeError("provider down")
    monkeypatch.setattr(llm_client, "extract_entities_and_triples", boom)

    async def fake_chat(messages, temperature=0.7):
        yield "ok"
    monkeypatch.setattr(llm_client, "astream_chat", fake_chat)
    with client.stream("POST", f"/api/conversations/{conv['id']}/messages", headers=user["headers"], json={"content": "hello"}) as r:
        events = [json.loads(line[5:]) for line in r.iter_lines() if line.startswith("data:")]
    assert "Your message was answered" in events[-1].get("error", "")  # the reply itself was still saved
    assert len(client.get(f"/api/conversations/{conv['id']}/messages", headers=user["headers"]).json()) == 2


# ---------- the API accepts the new type ----------
def test_hybrid_can_be_chosen_when_creating_switching_and_for_personas(client, user, conv, monkeypatch):
    async def fake_summarize(current_summary, new_messages):
        return ""
    monkeypatch.setattr(llm_client, "summarize_conversation", fake_summarize)
    assert client.post("/api/conversations", headers=user["headers"], json={"memory_type": " Hybrid "}).json()["memory_type"] == "hybrid"
    r = client.patch(f"/api/conversations/{conv['id']}", headers=user["headers"], json={"memory_type": "hybrid"})
    assert r.status_code == 200 and r.json()["memory_type"] == "hybrid"
    p = client.post("/api/personas", headers=user["headers"], json={"id": "mixer", "name": "Mixer", "system_prompt": "Be nice and helpful to everyone always.", "default_memory": "hybrid"})
    assert p.status_code in (200, 201), p.text
    assert client.get("/").json()["supported_memory_techniques"][-1] == "hybrid"


def test_a_failed_part_turns_the_remember_step_red_and_names_it(client, user, monkeypatch):
    conv = _hybrid_chat(client, user)
    _fake_llm(monkeypatch)
    kg = memory_manager.get_memory_strategy("kg")

    async def broken(**kwargs):
        raise RuntimeError("graph store down SECRET-123")
    monkeypatch.setattr(kg, "update_memory", broken)

    async def fake_chat(messages, temperature=0.7):
        yield "ok"
    monkeypatch.setattr(llm_client, "astream_chat", fake_chat)
    with client.stream("POST", f"/api/conversations/{conv['id']}/messages", headers=user["headers"], json={"content": "Alice Johnson leads Falcon"}) as r:
        events = [json.loads(line[5:]) for line in r.iter_lines() if line.startswith("data:")]
    remember = [e for e in events if e["type"] == "stage" and e["name"] == "remember"][0]
    assert remember["ok"] is False and remember["detail"].startswith("Graph could not be updated")
    assert "SECRET-123" not in json.dumps(events)  # the error text never reaches the browser
