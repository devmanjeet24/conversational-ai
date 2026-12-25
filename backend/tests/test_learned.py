from backend.app.core.database import SessionLocal
from backend.app.models.db_models import Entity, EntityHistory, KGTriple, Message


def _setup(conv_id):
    """Two turns. Turn 1 taught: fact Alice-leads-Falcon, entity Alice (new). Turn 2 updated Alice and taught entity Zed."""
    db = SessionLocal()
    try:
        m1 = Message(conversation_id=conv_id, role="user", content="q1", token_count=1)
        m2 = Message(conversation_id=conv_id, role="user", content="q2", token_count=1)
        db.add_all([m1, m2])
        db.flush()
        t = KGTriple(conversation_id=conv_id, subject="Alice", predicate="works_at", object="Acme", source_message_id=m1.id)
        hand = KGTriple(conversation_id=conv_id, subject="Typed", predicate="by", object="hand", source_message_id=None)
        alice = Entity(conversation_id=conv_id, name="Alice", entity_type="person", description="v1; v2", message_count=2)
        zed = Entity(conversation_id=conv_id, name="Zed", entity_type="person", description="zed", message_count=1)
        db.add_all([t, hand, alice, zed])
        db.flush()
        a1 = EntityHistory(entity_id=alice.id, version=1, description_snapshot="v1", source_message_id=m1.id)
        a2 = EntityHistory(entity_id=alice.id, version=2, description_snapshot="v1; v2", source_message_id=m2.id)
        z1 = EntityHistory(entity_id=zed.id, version=1, description_snapshot="zed", source_message_id=m2.id)
        db.add_all([a1, a2, z1])
        db.commit()
        return {"m1": m1.id, "m2": m2.id, "triple": t.id, "alice": alice.id, "a1": a1.id, "a2": a2.id, "z1": z1.id}
    finally:
        db.close()


def _learned(client, user, cid):
    r = client.get(f"/api/conversations/{cid}/memory/learned", headers=user["headers"])
    assert r.status_code == 200, r.text
    return r.json()


def _forget(client, user, cid, history_id):
    return client.delete(f"/api/conversations/{cid}/memory/learned/entity/{history_id}", headers=user["headers"])


def test_lists_what_each_message_taught(client, user, conv):
    ids = _setup(conv["id"])
    items = _learned(client, user, conv["id"])
    by_msg = {}
    for i in items:
        by_msg.setdefault(i["message_id"], []).append((i["kind"], i["text"], i["note"], i["removable"]))
    assert by_msg[ids["m1"]] == [("fact", "Alice works at Acme", None, True), ("entity", "Alice", "new", True)]
    assert by_msg[ids["m2"]] == [("entity", "Alice", "updated", True), ("entity", "Zed", "new", True)]
    assert all(i["text"] != "Typed by hand" for i in items)  # no source message: not shown under any reply


def test_an_update_that_has_later_versions_on_top_is_not_removable(client, user, conv):
    ids = _setup(conv["id"])
    db = SessionLocal()
    try:
        db.add(EntityHistory(entity_id=ids["alice"], version=3, description_snapshot="v1; v2; v3", source_message_id=ids["m2"]))
        db.commit()
    finally:
        db.close()
    flags = {(i["id"]): i["removable"] for i in _learned(client, user, conv["id"]) if i["kind"] == "entity"}
    assert flags[ids["a1"]] is True    # a new entity can always go
    assert flags[ids["a2"]] is False   # v3 is built on top of it
    assert _forget(client, user, conv["id"], ids["a2"]).status_code == 409


def test_forgetting_a_new_entity_deletes_it_with_its_history(client, user, conv):
    ids = _setup(conv["id"])
    assert _forget(client, user, conv["id"], ids["z1"]).status_code == 200
    db = SessionLocal()
    try:
        assert db.query(Entity).filter(Entity.name == "Zed", Entity.conversation_id == conv["id"]).count() == 0
        assert db.query(EntityHistory).filter(EntityHistory.id == ids["z1"]).count() == 0
    finally:
        db.close()
    assert [i["text"] for i in _learned(client, user, conv["id"]) if i["text"] == "Zed"] == []


def test_forgetting_the_latest_update_goes_back_to_the_version_before(client, user, conv):
    ids = _setup(conv["id"])
    assert _forget(client, user, conv["id"], ids["a2"]).status_code == 200
    db = SessionLocal()
    try:
        alice = db.query(Entity).filter(Entity.id == ids["alice"]).one()
        assert alice.description == "v1" and alice.message_count == 1
        assert [h.version for h in alice.history] == [1]
    finally:
        db.close()


def test_forgetting_needs_the_right_chat_and_owner(client, user, other_user, conv):
    ids = _setup(conv["id"])
    other_chat = client.post("/api/conversations", headers=user["headers"], json={"title": "o"}).json()
    assert _forget(client, user, other_chat["id"], ids["z1"]).status_code == 404       # an item of another chat
    assert _forget(client, user, conv["id"], 999999).status_code == 404
    assert _forget(client, other_user, conv["id"], ids["z1"]).status_code in (403, 404)  # someone else's chat
    assert client.get(f"/api/conversations/{conv['id']}/memory/learned", headers=other_user["headers"]).status_code in (403, 404)
    assert client.get(f"/api/conversations/{conv['id']}/memory/learned").status_code == 401
    assert len([i for i in _learned(client, user, conv["id"]) if i["text"] == "Zed"]) == 1  # nothing was deleted


def test_a_chat_with_nothing_learned_gives_an_empty_list(client, user, conv):
    assert _learned(client, user, conv["id"]) == []
