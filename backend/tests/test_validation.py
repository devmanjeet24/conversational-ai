import pytest

P = {"id": "MyBot", "name": "x", "system_prompt": "be nice"}


def test_long_title_is_a_422_not_a_500(client, user):
    r = client.post("/api/conversations", headers=user["headers"], json={"title": "x" * 300})
    assert r.status_code == 422


def test_blank_title_on_create_falls_back_to_default(client, user):
    r = client.post("/api/conversations", headers=user["headers"], json={"title": "   "})
    assert r.status_code == 201 and r.json()["title"] == "New Conversation"


def test_blank_title_on_rename_is_rejected(client, user, conv):
    assert client.patch(f"/api/conversations/{conv['id']}", headers=user["headers"], json={"title": "   "}).status_code == 422


@pytest.mark.parametrize("bad", ["banana", "mixed", ""])
def test_unknown_memory_type_is_rejected(client, user, conv, bad):
    assert client.post("/api/conversations", headers=user["headers"], json={"memory_type": bad}).status_code == 422
    assert client.patch(f"/api/conversations/{conv['id']}", headers=user["headers"], json={"memory_type": bad}).status_code == 422


def test_memory_type_is_case_insensitive(client, user):
    r = client.post("/api/conversations", headers=user["headers"], json={"memory_type": " KG "})
    assert r.status_code == 201 and r.json()["memory_type"] == "kg"


def test_persona_id_case_clash_is_a_400_not_a_500(client, user):
    assert client.post("/api/personas", headers=user["headers"], json=P).status_code == 201
    again = client.post("/api/personas", headers=user["headers"], json=P)
    assert again.status_code == 400
    assert client.post("/api/personas", headers=user["headers"], json={**P, "id": "mybot"}).status_code == 400


@pytest.mark.parametrize("patch", [{"name": ""}, {"name": "  "}, {"system_prompt": ""}, {"default_memory": "zzz"}, {"id": "bad id!"}, {"name": "n" * 101}])
def test_bad_persona_is_rejected(client, user, patch):
    import uuid
    body = {**P, "id": "p" + uuid.uuid4().hex[:8], **patch}
    assert client.post("/api/personas", headers=user["headers"], json=body).status_code == 422


def test_persona_in_use_cannot_be_deleted(client, user):
    client.post("/api/personas", headers=user["headers"], json={**P, "id": "inuse"})
    c = client.post("/api/conversations", headers=user["headers"], json={"persona_id": "inuse"}).json()
    assert c["persona_id"] == "inuse"
    r = client.delete("/api/personas/inuse", headers=user["headers"])
    assert r.status_code == 409 and "1 chat" in r.json()["detail"]
    client.delete(f"/api/conversations/{c['id']}", headers=user["headers"])
    assert client.delete("/api/personas/inuse", headers=user["headers"]).status_code == 200


def test_entity_and_triple_length_limits(client, user, conv):
    base = f"/api/conversations/{conv['id']}/memory"
    assert client.post(f"{base}/entities", headers=user["headers"], json={"name": "n" * 151, "description": "d"}).status_code == 422
    assert client.post(f"{base}/entities", headers=user["headers"], json={"name": "ok", "description": ""}).status_code == 422
    assert client.post(f"{base}/graph", headers=user["headers"], json={"subject": "s" * 151, "predicate": "p", "object": "o"}).status_code == 422
    assert client.post(f"{base}/graph", headers=user["headers"], json={"subject": "s", "predicate": "p", "object": "o"}).status_code == 201


def test_new_chats_do_not_carry_the_unused_auto_switch_setting(client, user):
    c = client.post("/api/conversations", headers=user["headers"], json={}).json()
    assert "auto_switch_enabled" not in c["memory_config"]


def test_every_builtin_persona_recommends_a_real_memory_type(client, user):
    personas = client.get("/api/personas", headers=user["headers"]).json()
    assert personas
    for p in personas:
        # Picking a persona makes the app create a chat with its recommended memory, so it must be accepted
        r = client.post("/api/conversations", headers=user["headers"], json={"persona_id": p["id"], "memory_type": p["default_memory"]})
        assert r.status_code == 201, (p["id"], p["default_memory"])


def test_old_builtin_persona_with_an_unknown_memory_type_gets_repaired(client):
    from backend.app.core.database import SessionLocal
    from backend.app.models.db_models import Persona
    from backend.app.routers.personas import repair_builtin_personas
    db = SessionLocal()
    try:
        db.query(Persona).filter(Persona.id == "business_analyst").update({"default_memory": "mixed"})
        db.commit()
        repair_builtin_personas(db)
        assert db.query(Persona).filter(Persona.id == "business_analyst").one().default_memory == "summary"
    finally:
        db.close()
