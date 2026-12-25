"""The six steps of one answer (Message, Context, Lookup, Reason, Stream, Remember), each proved by its real effect.

`one_turn` runs a single real chat turn through the API: a real database, a real document, a real calculator; only the model and
the embeddings are fake. Each test then looks at what one step left behind. The second half breaks one step at a time.
"""
import json

import pytest

from backend.app.core.config import settings
from backend.app.core.database import SessionLocal
from backend.app.llm.embeddings import EmbeddingError, embedder
from backend.app.memory.manager import memory_manager
from backend.app.models.db_models import Message, UserFact
from backend.app.routers import messages as messages_route

from tests.test_rag_retrieval import add_doc
from tests.test_tool_loop import reply, turn, uid

STEPS = ["message", "context", "lookup", "reason", "stream", "remember"]
DOC = "The budget of the Falcon project is 84000 rupees"
QUESTION = "What is 12.5% of the Falcon project budget? My cat is Mia."
SECRET = "secret detail: postgres://user:pw@host"


def _stages(events):
    return {e["name"]: e for e in events if e["type"] == "stage"}


def _saved(client, user, conv):
    return client.get(f"/api/conversations/{conv['id']}/messages", headers=user["headers"]).json()


def _facts(user):
    db = SessionLocal()
    try:
        return {f.text for f in db.query(UserFact).filter(UserFact.user_id == uid(user), UserFact.status == "active")}
    finally:
        db.close()


def _in_database(conv):
    db = SessionLocal()
    try:
        return [(m.role, m.content) for m in db.query(Message).filter(Message.conversation_id == conv["id"]).order_by(Message.created_at)]
    finally:
        db.close()


@pytest.fixture()
def one_turn(client, user, conv, fake_embedder, scripted, monkeypatch):
    monkeypatch.setattr(settings, "RAG_MIN_SCORE", 0.3)  # the fake embeddings only count shared words
    first_chat = client.post("/api/conversations", headers=user["headers"], json={"title": "first"}).json()
    scripted([{"text": "Nice name."}])
    turn(client, user, first_chat, "My dog is Bruno")  # a fact from ANOTHER chat, for the Context step to bring back
    add_doc(user, "budget.txt", [DOC])

    model = scripted([{"tools": [("calculator", {"expression": "0.125*84000"})]}, {"text": "It is 10,500 rupees."}])
    model.database_when_asked = []
    run = model._run

    def watched(messages, bound):
        model.database_when_asked.append(_in_database(conv))
        return run(messages, bound=bound)

    model._run = watched
    before = _facts(user)
    events = turn(client, user, conv, QUESTION)
    return {"events": events, "stages": _stages(events), "model": model, "facts_before": before}


def test_the_steps_finish_in_order_each_one_once_and_all_succeed(one_turn):
    stages = [e for e in one_turn["events"] if e["type"] == "stage"]
    assert [s["name"] for s in stages] == STEPS and all(s["ok"] for s in stages)
    kinds = [e["name"] if e["type"] == "stage" else e["type"] for e in one_turn["events"]]
    order = [kinds.index(k) for k in ("message", "context", "lookup", "tool", "reason", "token", "stream", "remember", "done")]
    assert order == sorted(order)


def test_step_1_message_is_in_the_database_before_the_model_is_asked(one_turn):
    assert one_turn["model"].database_when_asked[0] == [("user", QUESTION)]
    assert one_turn["stages"]["message"]["detail"].endswith("tokens received")


def test_step_2_context_brings_a_fact_from_another_chat_into_the_prompt(one_turn):
    system = one_turn["model"].rounds[0]["messages"][0].content
    assert "[ABOUT THE USER]" in system and "Bruno" in system
    assert one_turn["stages"]["context"]["detail"].startswith("Hybrid memory: 0 recent messages read")


def test_step_3_lookup_finds_the_document_and_puts_its_text_in_the_prompt(one_turn, client, user, conv):
    assert one_turn["stages"]["lookup"]["detail"].startswith("Found 1 chunk from budget.txt")
    assert f'<<<EXCERPT 1 from "budget.txt">>>\n{DOC}' in one_turn["model"].rounds[0]["messages"][0].content
    assert _saved(client, user, conv)[-1]["sources"][0]["filename"] == "budget.txt"


def test_step_4_reason_really_runs_the_calculator_and_gives_the_result_back(one_turn):
    assert "0.125*84000 = 10500" in one_turn["model"].rounds[1]["messages"][-1].content
    assert "Used: calculator." in one_turn["stages"]["reason"]["detail"]


def test_step_5_stream_sends_the_answer_in_pieces_and_saves_the_same_text(one_turn, client, user, conv):
    pieces = [e for e in one_turn["events"] if e["type"] == "token"]
    assert len(pieces) > 1 and reply(one_turn["events"]) == "It is 10,500 rupees."
    assert one_turn["stages"]["stream"]["detail"] == "4 words streamed"
    saved = _saved(client, user, conv)
    assert [m["role"] for m in saved] == ["user", "assistant"] and saved[1]["content"].strip() == reply(one_turn["events"])


def test_step_6_remember_writes_the_new_fact_to_the_database(one_turn, user):
    assert not any("Mia" in f for f in one_turn["facts_before"])
    assert any("Mia" in f for f in _facts(user))
    assert "1 fact about you saved" in one_turn["stages"]["remember"]["detail"].lower()


# ---------------------------------------------------------------------------- one step broken at a time
def _boom(*args, **kwargs):
    raise RuntimeError(SECRET)


async def _aboom(*args, **kwargs):
    raise RuntimeError(SECRET)


def _nothing_kept(client, user, conv, events, error):
    assert events[-1] == {"type": "error", "error": error}
    assert "done" not in [e["type"] for e in events] and SECRET not in json.dumps(events)
    assert _saved(client, user, conv) == []


def test_message_fails_the_turn_ends_and_the_model_is_never_asked(client, user, conv, scripted, monkeypatch):
    model = scripted([])
    monkeypatch.setattr(messages_route, "save_user_message", _boom)
    events = turn(client, user, conv, QUESTION)
    _nothing_kept(client, user, conv, events, "The assistant could not answer right now. Please try again in a moment.")
    assert _stages(events) == {} and model.rounds == []


def test_context_fails_the_error_names_the_step_and_the_model_is_never_asked(client, user, conv, scripted, monkeypatch):
    model = scripted([])
    monkeypatch.setattr(memory_manager, "get_context", _boom)
    events = turn(client, user, conv, QUESTION)
    _nothing_kept(client, user, conv, events, "Could not prepare the answer (Context step). Please try again.")
    assert list(_stages(events)) == ["message"] and model.rounds == []


def test_lookup_fails_the_step_is_red_and_the_answer_still_comes(client, user, conv, fake_embedder, scripted, monkeypatch):
    async def busy(text):
        raise EmbeddingError("busy")

    add_doc(user, "budget.txt", [DOC])
    monkeypatch.setattr(embedder, "embed_query", busy)
    model = scripted([{"text": "I could not look it up."}])
    events = turn(client, user, conv, QUESTION)
    lookup = _stages(events)["lookup"]
    assert lookup["ok"] is False and lookup["detail"].startswith("Document search failed")
    assert "searching them failed" in model.rounds[0]["messages"][0].content  # the model is told, so it does not invent
    assert events[-1]["type"] == "done" and len(_saved(client, user, conv)) == 2


def test_reason_fails_because_the_model_does_and_nothing_is_kept(client, user, conv, scripted):
    scripted([{"raise": ValueError(SECRET)}])
    events = turn(client, user, conv, QUESTION)
    _nothing_kept(client, user, conv, events, "The assistant could not answer right now. Please try again in a moment.")
    assert list(_stages(events)) == ["message", "context", "lookup"]


def test_reason_with_a_failed_tool_is_red_and_says_which_tool(client, user, conv, scripted):
    scripted([{"tools": [("calculator", {"expression": "1/0"})]}, {"text": "That cannot be worked out."}])
    events = turn(client, user, conv, QUESTION)
    reason = _stages(events)["reason"]
    assert reason["ok"] is False and "calculator (failed)" in reason["detail"]
    assert _saved(client, user, conv)[-1]["tools"] == [{"name": "calculator", "ok": False}]


def test_stream_breaks_in_the_middle_and_half_an_answer_is_not_saved(client, user, conv, scripted):
    model = scripted([{"text": "Half an"}])
    run = model._run

    async def cut(messages, bound):
        async for chunk in run(messages, bound=bound):
            yield chunk
        raise ValueError(SECRET)

    model._run = cut
    events = turn(client, user, conv, QUESTION)
    assert [e for e in events if e["type"] == "token"]
    _nothing_kept(client, user, conv, events, "The assistant could not answer right now. Please try again in a moment.")
    assert "stream" not in _stages(events)


def test_remember_fails_the_step_is_red_and_the_answer_is_kept(client, user, conv, scripted, monkeypatch):
    scripted([{"text": "It is 10,500."}])
    monkeypatch.setattr(memory_manager, "update", _aboom)
    events = turn(client, user, conv, QUESTION)
    remember = _stages(events)["remember"]
    assert remember["ok"] is False and remember["detail"] == "Memory could not be updated this time"
    assert events[-1]["type"] == "done" and SECRET not in json.dumps(events)
    assert len(_saved(client, user, conv)) == 2
