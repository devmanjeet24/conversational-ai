"""Custom personas from start to end: create, list, use in a chat, delete, and nobody else's business."""
import uuid

import pytest

from backend.app.llm.client import llm_client


@pytest.fixture()
def mine(client, user):
    body = {"id": f"p-{uuid.uuid4().hex[:8]}", "name": "Pirate", "system_prompt": "Talk like a pirate named Zorblax.", "default_memory": "entity"}
    r = client.post("/api/personas", headers=user["headers"], json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _ids(client, who):
    return [p["id"] for p in client.get("/api/personas", headers=who["headers"]).json()]


def test_a_new_persona_is_listed_after_the_builtin_ones(client, user, mine):
    assert mine["is_builtin"] is False and mine["default_memory"] == "entity"
    listed = client.get("/api/personas", headers=user["headers"]).json()
    assert mine["id"] in [p["id"] for p in listed]
    flags = [p["is_builtin"] for p in listed]
    assert flags == sorted(flags, reverse=True)
    assert client.get(f"/api/personas/{mine['id']}", headers=user["headers"]).json()["name"] == "Pirate"


def test_other_people_cannot_see_open_or_delete_it(client, user, other_user, mine):
    h = other_user["headers"]
    assert mine["id"] not in _ids(client, other_user)
    assert client.get(f"/api/personas/{mine['id']}", headers=h).status_code == 404
    assert client.delete(f"/api/personas/{mine['id']}", headers=h).status_code == 404
    assert mine["id"] in _ids(client, user)


def test_its_prompt_reaches_the_model(client, user, mine, monkeypatch):
    seen = []

    async def fake(messages, temperature=0.7):
        seen.extend(messages)
        yield "Arr"
    monkeypatch.setattr(llm_client, "astream_chat", fake)
    conv = client.post("/api/conversations", headers=user["headers"], json={"title": "t", "persona_id": mine["id"]}).json()
    assert client.post(f"/api/conversations/{conv['id']}/messages", headers=user["headers"], json={"content": "tell me something"}).status_code == 200
    assert "pirate named Zorblax" in seen[0].content


def test_it_can_be_deleted_once_and_builtin_ones_never(client, user, mine):
    url = f"/api/personas/{mine['id']}"
    assert client.delete(url, headers=user["headers"]).status_code == 200
    assert client.delete(url, headers=user["headers"]).status_code == 404 and mine["id"] not in _ids(client, user)
    assert client.delete("/api/personas/general_assistant", headers=user["headers"]).status_code == 403


def test_login_is_required(client):
    assert client.get("/api/personas").status_code == 401
    assert client.post("/api/personas", json={"id": "x", "name": "x", "system_prompt": "x"}).status_code == 401
    assert client.delete("/api/personas/general_assistant").status_code == 401
