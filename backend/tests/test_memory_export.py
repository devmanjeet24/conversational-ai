from backend.app.core.database import SessionLocal
from backend.app.models.db_models import ConversationSummary, Entity, EntityHistory, KGTriple


def _seed(conv_id, user_id=None):
    db = SessionLocal()
    try:
        e = Entity(conversation_id=conv_id, name="Priya", entity_type="person", description="Works at Acme in Pune", message_count=2, user_id=user_id)
        db.add(e)
        db.flush()
        db.add(EntityHistory(entity_id=e.id, version=2, description_snapshot="Works at Acme in Pune", source_message_id=None))
        db.add(EntityHistory(entity_id=e.id, version=1, description_snapshot="Works at Acme", source_message_id=None))
        db.add(Entity(conversation_id=None, name="GlobalOne", entity_type="concept", description="not this chat", is_global=True, user_id=user_id))
        db.add(KGTriple(conversation_id=conv_id, subject="Priya", predicate="works_at", object="Acme"))
        db.add(KGTriple(conversation_id=conv_id, subject="Acme", predicate="located_in", object="Pune"))
        db.add(ConversationSummary(conversation_id=conv_id, summary_text="Talked about Priya's job."))
        db.commit()
    finally:
        db.close()


def test_the_memory_export_has_entities_with_their_versions_facts_and_summary(client, user, conv):
    _seed(conv["id"])
    r = client.get(f"/api/conversations/{conv['id']}/memory/export", headers=user["headers"])
    assert r.status_code == 200
    d = r.json()
    assert d["chat"]["id"] == conv["id"] and d["exported_at"]
    assert d["summary"]["running"] == "Talked about Priya's job."
    [priya] = d["entities"]  # the person's global entity is not part of this chat's memory
    assert (priya["name"], priya["type"], priya["mentions"]) == ("Priya", "person", 2)
    assert [v["version"] for v in priya["versions"]] == [1, 2] and priya["versions"][0]["description"] == "Works at Acme"
    assert [(f["subject"], f["relation"], f["object"]) for f in d["facts"]] == [("Priya", "works_at", "Acme"), ("Acme", "located_in", "Pune")]


def test_an_empty_memory_exports_as_empty_lists(client, user, conv):
    d = client.get(f"/api/conversations/{conv['id']}/memory/export", headers=user["headers"]).json()
    assert d["entities"] == [] and d["facts"] == [] and d["summary"]["running"] is None


def test_nobody_else_can_export_my_memory(client, user, other_user, conv):
    _seed(conv["id"])
    assert client.get(f"/api/conversations/{conv['id']}/memory/export", headers=other_user["headers"]).status_code == 404
    assert client.get(f"/api/conversations/{conv['id']}/memory/export").status_code == 401
