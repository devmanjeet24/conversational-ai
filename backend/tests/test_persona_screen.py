"""What the Personas screen relies on: create, delete, ownership, and a delete that is blocked while a chat uses the persona."""
import uuid


def _create(client, who, **extra):
    body = {"id": f"p_{uuid.uuid4().hex}", "name": "Chef", "system_prompt": "Answer like a chef.", "personality": "", **extra}
    r = client.post("/api/personas", headers=who["headers"], json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _ids(client, who):
    return {p["id"] for p in client.get("/api/personas", headers=who["headers"]).json()}


def test_create_with_the_screens_fields_then_delete(client, user):
    made = _create(client, user)
    assert made["is_builtin"] is False and made["default_memory"] == "hybrid"
    assert made["id"] in _ids(client, user)
    assert client.delete(f"/api/personas/{made['id']}", headers=user["headers"]).status_code == 200
    assert made["id"] not in _ids(client, user)


def test_someone_elses_persona_cannot_be_seen_or_deleted(client, user, other_user):
    made = _create(client, user)
    assert made["id"] not in _ids(client, other_user)
    assert client.delete(f"/api/personas/{made['id']}", headers=other_user["headers"]).status_code == 404
    assert made["id"] in _ids(client, user)


def test_a_builtin_persona_cannot_be_deleted(client, user):
    r = client.delete("/api/personas/code_helper", headers=user["headers"])
    assert r.status_code == 403 and r.json()["detail"] == "Built-in personas cannot be deleted."


def test_a_persona_used_by_a_chat_even_an_archived_one_is_kept(client, user):
    made = _create(client, user)
    chat = client.post("/api/conversations", headers=user["headers"], json={"persona_id": made["id"], "title": "x"}).json()
    assert client.post(f"/api/conversations/{chat['id']}/archive", headers=user["headers"]).status_code == 200
    r = client.delete(f"/api/personas/{made['id']}", headers=user["headers"])
    assert r.status_code == 409 and "used by 1 chat." in r.json()["detail"]
    client.delete(f"/api/conversations/{chat['id']}", headers=user["headers"])
    assert client.delete(f"/api/personas/{made['id']}", headers=user["headers"]).status_code == 200
