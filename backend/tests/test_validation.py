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


# ---- Phase 1, item 2: a new chat takes the persona's recommended memory, or Hybrid
def test_new_chat_without_memory_type_uses_the_personas_recommendation(client, user):
    for p in client.get("/api/personas", headers=user["headers"]).json():
        r = client.post("/api/conversations", headers=user["headers"], json={"persona_id": p["id"]})
        assert r.json()["memory_type"] == p["default_memory"], p["id"]


def test_new_chat_with_no_persona_and_no_memory_type_is_one_of_the_five(client, user):
    r = client.post("/api/conversations", headers=user["headers"], json={})
    assert r.json()["memory_type"] in {"buffer", "summary", "entity", "kg", "hybrid"}


def test_unknown_persona_falls_back_to_general_assistant_memory(client, user):
    ga = next(p for p in client.get("/api/personas", headers=user["headers"]).json() if p["id"] == "general_assistant")
    r = client.post("/api/conversations", headers=user["headers"], json={"persona_id": "does_not_exist"})
    assert r.json()["persona_id"] == "general_assistant" and r.json()["memory_type"] == ga["default_memory"]


def test_an_explicit_memory_type_still_wins_over_the_persona(client, user):
    r = client.post("/api/conversations", headers=user["headers"], json={"persona_id": "code_helper", "memory_type": "summary"})
    assert r.json()["memory_type"] == "summary"


def test_custom_persona_without_default_memory_recommends_hybrid(client, user):
    r = client.post("/api/personas", headers=user["headers"], json={"id": "mine_one", "name": "Mine", "system_prompt": "Be brief."})
    assert r.status_code in (200, 201) and r.json()["default_memory"] == "hybrid"
    c = client.post("/api/conversations", headers=user["headers"], json={"persona_id": "mine_one"})
    assert c.json()["memory_type"] == "hybrid"


# ---- General Assistant now recommends Hybrid; databases that saved "buffer" for it are updated on startup
def test_general_assistant_recommends_hybrid(client, user):
    ga = next(p for p in client.get("/api/personas", headers=user["headers"]).json() if p["id"] == "general_assistant")
    assert ga["default_memory"] == "hybrid"


def test_existing_builtin_rows_follow_personas_json_but_other_choices_stay(client):
    from backend.app.core.database import SessionLocal
    from backend.app.models.db_models import Persona
    from backend.app.routers.personas import repair_builtin_personas
    db = SessionLocal()
    try:
        db.query(Persona).filter(Persona.id == "general_assistant").update({"default_memory": "buffer"})  # a database from before this change
        db.commit()
        repair_builtin_personas(db)
        rows = {p.id: p.default_memory for p in db.query(Persona).filter(Persona.is_builtin == True).all()}  # noqa: E712
        assert rows["general_assistant"] == "hybrid"
        assert rows["code_helper"] == "entity" and rows["creative_writer"] == "kg" and rows["business_analyst"] == "summary"
    finally:
        db.close()


def test_the_repair_never_touches_custom_personas(client, user):
    from backend.app.core.database import SessionLocal
    from backend.app.models.db_models import Persona
    from backend.app.routers.personas import repair_builtin_personas
    client.post("/api/personas", headers=user["headers"], json={"id": "keep_buffer", "name": "K", "system_prompt": "x", "default_memory": "buffer"})
    db = SessionLocal()
    try:
        repair_builtin_personas(db)
        assert db.query(Persona).filter(Persona.id == "keep_buffer").one().default_memory == "buffer"
    finally:
        db.close()
