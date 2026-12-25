"""Each of the five memory strategies in a real chat: what was said in one turn is in the prompt of the next one."""
import pytest

from tests.test_tool_loop import turn

LABELS = {"buffer": "Buffer", "summary": "Summary", "entity": "Entity", "kg": "Knowledge graph", "hybrid": "Hybrid"}


@pytest.mark.parametrize("kind", list(LABELS))
def test_the_next_turn_knows_what_was_said(client, user, scripted, kind):
    chat = client.post("/api/conversations", headers=user["headers"], json={"title": kind, "memory_type": kind}).json()
    model = scripted([{"text": "Nice."}, {"text": "Sure."}])
    turn(client, user, chat, "The Falcon project uses Postgres and is led by Meera")
    events = turn(client, user, chat, "Who leads the project I told you about?")
    sent = model.rounds[1]["messages"]
    assert any("led by Meera" in str(m.content) for m in sent[1:])  # the recent messages, in every strategy
    detail = [e for e in events if e.get("name") == "context"][0]["detail"]
    assert detail.startswith(f"{LABELS[kind]} memory: 2 recent messages read")
    if kind in ("entity", "hybrid"):
        assert "Falcon" in sent[0].content and "saved notes added" in detail  # and the notes this strategy keeps
