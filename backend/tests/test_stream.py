import json

from backend.app.llm.client import llm_client

SECRET = "AIzaSyFAKE-secret-key-in-a-provider-error https://internal.example/v1"


def _events(resp):
    out = []
    for line in resp.iter_lines():
        if line.startswith("data:"):
            out.append(json.loads(line[5:]))
    return out


def _send(client, user, conv, text="hello"):
    with client.stream("POST", f"/api/conversations/{conv['id']}/messages", headers=user["headers"], json={"content": text}) as r:
        return r.status_code, _events(r)


def test_a_normal_reply_streams_and_is_saved(client, user, conv, monkeypatch):
    async def fake(messages, temperature=0.7):
        for part in ["Hi ", "there"]:
            yield part
    monkeypatch.setattr(llm_client, "astream_chat", fake)
    status, events = _send(client, user, conv)
    assert status == 200
    assert "".join(e["token"] for e in events if e["type"] == "token") == "Hi there"
    assert events[-1]["type"] == "done"
    msgs = client.get(f"/api/conversations/{conv['id']}/messages", headers=user["headers"]).json()
    assert [(m["role"], m["content"]) for m in msgs] == [("user", "hello"), ("assistant", "Hi there")]


def test_provider_errors_never_reach_the_browser(client, user, conv, monkeypatch):
    async def boom(messages, temperature=0.7):
        raise RuntimeError(SECRET)
        yield  # pragma: no cover
    monkeypatch.setattr(llm_client, "astream_chat", boom)
    status, events = _send(client, user, conv)
    err = [e for e in events if e["type"] == "error"]
    assert err and "could not answer" in err[0]["error"]
    assert "AIza" not in json.dumps(events) and "internal.example" not in json.dumps(events)
    # a failed turn saves nothing, so the user can simply retry
    assert client.get(f"/api/conversations/{conv['id']}/messages", headers=user["headers"]).json() == []


# ---- the "how I answered" strip: one stage event as each step finishes ----

STAGES = ["message", "context", "lookup", "reason", "stream", "remember"]


def test_stage_events_arrive_in_order_and_the_old_events_are_unchanged(client, user, conv, monkeypatch):
    async def fake(messages, temperature=0.7):
        for part in ["Hi ", "there"]:
            yield part
    monkeypatch.setattr(llm_client, "astream_chat", fake)
    status, events = _send(client, user, conv)
    assert status == 200
    stages = [e for e in events if e["type"] == "stage"]
    assert [e["name"] for e in stages] == STAGES
    assert all(e["ok"] is True and e["detail"] for e in stages)
    kinds = [e["type"] for e in events]
    assert kinds[0] == "stage" and kinds[-1] == "done"
    assert "metadata" in kinds and kinds.count("token") == 2
    # reason is reported when the first word arrives, stream after the last one
    assert kinds.index("token") == kinds.index("stage", [i for i, e in enumerate(events) if e.get("name") == "reason"][0]) + 1
    assert "".join(e["token"] for e in events if e["type"] == "token") == "Hi there"


def test_stage_details_are_plain_sentences_without_secrets(client, user, conv, monkeypatch):
    async def fake(messages, temperature=0.7):
        yield "ok"
    monkeypatch.setattr(llm_client, "astream_chat", fake)
    _, events = _send(client, user, conv, "hello there")
    text = " ".join(e["detail"] for e in events if e["type"] == "stage")
    assert "recent message" in text and "tokens" in text and "word" in text
    assert "hello there" not in text and "system" not in text.lower()
    assert all(set(e) == {"type", "name", "detail", "ok"} for e in events if e["type"] == "stage")


def test_a_provider_error_stops_the_stages_at_reason(client, user, conv, monkeypatch):
    async def boom(messages, temperature=0.7):
        raise RuntimeError(SECRET)
        yield  # pragma: no cover
    monkeypatch.setattr(llm_client, "astream_chat", boom)
    _, events = _send(client, user, conv)
    names = [e["name"] for e in events if e["type"] == "stage"]
    assert names == ["message", "context", "lookup"]  # no reason, stream or remember for a reply that never came
    assert SECRET not in json.dumps(events)


def test_remember_detail_reads_each_memory_type():
    from backend.app.chains.sequential import remember_detail
    assert remember_detail({"memory_type": "entity", "new_entities": 2, "updated_entities": 0}) == "2 new entities"
    assert remember_detail({"memory_type": "entity", "new_entities": 1, "updated_entities": 1}) == "1 new and 1 updated entities"
    assert remember_detail({"memory_type": "kg", "extracted_triples": 1}) == "1 fact linked in the graph"
    assert "Summary updated" in remember_detail({"memory_type": "summary", "summarized": True})
    assert "Nothing new" in remember_detail({"memory_type": "buffer", "status": "updated"})
    hybrid = {"memory_type": "hybrid", "entity": {"new_entities": 3, "updated_entities": 0}, "kg": {"extracted_triples": 2}, "summary": {"summarized": False}}
    assert remember_detail(hybrid) == "3 new entities, 2 facts linked in the graph"
    assert "Nothing new" in remember_detail(None)


# ---- Phase 1, item 8: the question is saved BEFORE the model is called
def _history(client, user, conv):
    return [(m["role"], m["content"]) for m in client.get(f"/api/conversations/{conv['id']}/messages", headers=user["headers"]).json()]


def test_the_question_is_already_saved_while_the_model_is_still_working(client, user, conv, monkeypatch):
    seen = {}

    async def fake(messages, temperature=0.7):
        from backend.app.core.database import SessionLocal
        from backend.app.models.db_models import Message
        db = SessionLocal()  # (the test client cannot be called from inside the server's own event loop)
        try:
            seen["saved_then"] = [(m.role, m.content) for m in db.query(Message).filter(Message.conversation_id == conv["id"]).order_by(Message.created_at).all()]  # what a crash right now would have left behind
        finally:
            db.close()
        yield "Hi"
    monkeypatch.setattr(llm_client, "astream_chat", fake)
    _send(client, user, conv, "remember me")
    assert seen["saved_then"] == [("user", "remember me")]
    assert _history(client, user, conv) == [("user", "remember me"), ("assistant", "Hi")]


def test_the_model_sees_the_question_once_not_twice(client, user, conv, monkeypatch):
    sent = {}

    async def fake(messages, temperature=0.7):
        sent["texts"] = [m.content for m in messages if m.type == "human"]
        yield "ok"
    monkeypatch.setattr(llm_client, "astream_chat", fake)
    _send(client, user, conv, "first")
    _send(client, user, conv, "second")
    assert sent["texts"] == ["first", "second"]  # one earlier turn, plus the new question once


def test_a_failed_turn_still_keeps_nothing_and_frees_the_files(client, user, conv, monkeypatch):
    async def boom(messages, temperature=0.7):
        raise RuntimeError("down")
        yield  # pragma: no cover
    monkeypatch.setattr(llm_client, "astream_chat", boom)
    up = client.post("/api/attachments", headers=user["headers"], files={"file": ("n.txt", b"some notes", "text/plain")})
    assert up.status_code in (200, 201), up.text
    att = up.json()["id"]
    with client.stream("POST", f"/api/conversations/{conv['id']}/messages", headers=user["headers"], json={"content": "read this", "attachment_ids": [att]}) as r:
        events = _events(r)
    assert any(e["type"] == "error" for e in events)
    assert _history(client, user, conv) == []
    # the file is still there and can go with the retry
    again = client.post("/api/conversations/%s/messages" % conv["id"], headers=user["headers"], json={"content": "read this", "attachment_ids": [att]})
    assert again.status_code == 200


def test_stopping_before_any_word_keeps_nothing_and_stopping_later_keeps_the_partial_reply(client, user, conv):
    from backend.app.routers.messages import discard_unanswered_message, save_partial_turn, save_user_message
    mid = save_user_message(conv["id"], "q1", [])
    save_partial_turn(conv["id"], "q1", "   ", [], mid)  # Stop before the first word
    assert _history(client, user, conv) == []
    mid = save_user_message(conv["id"], "q2", [])
    save_partial_turn(conv["id"], "q2", "half an ans", [], mid)  # Stop in the middle
    assert _history(client, user, conv) == [("user", "q2"), ("assistant", "half an ans")]  # the question is not saved twice
    discard_unanswered_message(None)  # harmless


def test_a_server_stop_during_the_answer_leaves_the_question_behind(client, user, conv, monkeypatch):
    """A crash cannot run any clean-up code. The question stays; the next message goes on after it."""
    from backend.app.routers.messages import save_user_message
    save_user_message(conv["id"], "unanswered", [])
    assert _history(client, user, conv) == [("user", "unanswered")]

    async def fake(messages, temperature=0.7):
        yield "back"
    monkeypatch.setattr(llm_client, "astream_chat", fake)
    _send(client, user, conv, "hello again")
    assert _history(client, user, conv) == [("user", "unanswered"), ("user", "hello again"), ("assistant", "back")]


def test_remember_status_names_each_failed_part():
    from backend.app.chains.sequential import remember_status
    assert remember_status({"new_entities": 2}) == (True, "2 new entities")
    ok, line = remember_status({"entity": {"new_entities": 2}, "failed": ["kg"]})
    assert ok is False and line == "Graph could not be updated. Saved: 2 new entities"
    ok, line = remember_status({"failed": ["about_you"]})
    assert (ok, line) == (False, "About you could not be updated")
    ok, line = remember_status({"failed": ["entity", "kg", "about_you", "kg"]})
    assert ok is False and line.startswith("Entities, Graph and About you could not be updated")
    assert remember_status(None)[0] is True
    assert remember_status({"failed": ["x<script>"]})[1] == "Memory could not be updated"  # unknown names never echo
