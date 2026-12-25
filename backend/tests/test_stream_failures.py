"""A turn that fails outside the model call must still END the stream honestly: an "error" event, and nothing half-saved."""
import json

import pytest
from sqlalchemy.orm import Session

from backend.app.chains import sequential
from backend.app.llm.client import llm_client
from backend.app.memory.manager import memory_manager
from backend.app.models.db_models import Message


def _send(client, user, conv, text="What did I say?"):
    r = client.post(f"/api/conversations/{conv['id']}/messages", headers=user["headers"], json={"content": text})
    assert r.status_code == 200
    return [json.loads(line[6:]) for line in r.text.split("\n\n") if line.startswith("data: ")]


def _saved(client, user, conv):
    return client.get(f"/api/conversations/{conv['id']}/messages", headers=user["headers"]).json()


@pytest.fixture()
def model(monkeypatch):
    async def fake(messages, temperature=0.7):
        yield "Here is the answer."
    monkeypatch.setattr(llm_client, "astream_chat", fake)


def _boom(*args, **kwargs):
    raise RuntimeError("secret detail: postgres://user:pw@host")


@pytest.mark.parametrize("target, name, step", [
    (memory_manager, "get_context", "Context"),
    (sequential, "format_messages_for_llm", "Reason"),
])
def test_a_failure_while_preparing_names_the_step_and_keeps_nothing(client, user, conv, model, monkeypatch, target, name, step):
    monkeypatch.setattr(target, name, _boom)
    events = _send(client, user, conv)
    assert events[-1] == {"type": "error", "error": f"Could not prepare the answer ({step} step). Please try again."}
    assert not [e for e in events if e["type"] in ("token", "done")]
    assert "secret detail" not in json.dumps(events)
    assert _saved(client, user, conv) == []
    monkeypatch.undo()  # the next try works, and there is no leftover question
    monkeypatch.setattr(llm_client, "astream_chat", _one)
    assert _send(client, user, conv)[-1]["type"] == "done"
    assert [m["role"] for m in _saved(client, user, conv)] == ["user", "assistant"]


async def _one(messages, **kwargs):
    yield "ok"


def test_a_reply_that_cannot_be_saved_says_so_and_leaves_no_half_turn(client, user, conv, model, monkeypatch):
    real = Session.commit

    def commit(self):
        if any(isinstance(o, Message) and o.role == "assistant" for o in self.new):
            _boom()
        return real(self)

    monkeypatch.setattr(Session, "commit", commit)
    events = _send(client, user, conv)
    assert events[-1] == {"type": "error", "error": "Your answer could not be saved. Please try again."}
    assert not [e for e in events if e["type"] == "done" or e.get("name") == "remember"]
    assert _saved(client, user, conv) == []


def test_a_memory_failure_after_saving_keeps_the_reply_and_keeps_its_old_wording(client, user, conv, model, monkeypatch):
    async def broken(*args, **kwargs):
        _boom()

    monkeypatch.setattr(memory_manager, "update", broken)
    events = _send(client, user, conv)
    assert events[-1] == {"type": "done", "error": "Your message was answered, but the memory could not be updated."}
    assert [m["role"] for m in _saved(client, user, conv)] == ["user", "assistant"]
