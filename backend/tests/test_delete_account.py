from backend.app.core.database import SessionLocal
from backend.app.models.db_models import (
    Conversation, ConversationSummary, Entity, EntityHistory, KGTriple, Message, Persona, User,
)


def _fill(client, user, tag):
    """A chat with every kind of child row, plus a global entity and a custom persona."""
    h = user["headers"]
    cid = client.post("/api/conversations", headers=h, json={"title": f"chat {tag}"}).json()["id"]
    client.post(f"/api/conversations/{cid}/memory/entities", headers=h, json={"name": f"E{tag}", "description": "d"})
    client.post(f"/api/conversations/{cid}/memory/entities", headers=h, json={"name": f"E{tag}", "description": "more"})  # a 2nd history version
    client.post(f"/api/conversations/{cid}/memory/entities", headers=h, json={"name": f"G{tag}", "description": "g", "is_global": True})
    client.post(f"/api/conversations/{cid}/memory/graph", headers=h, json={"subject": "a", "predicate": "b", "object": "c"})
    client.post(f"/api/personas", headers=h, json={"id": f"p{tag}", "name": "n", "system_prompt": "s"})
    db = SessionLocal()
    try:
        db.add(Message(conversation_id=cid, role="user", content="hi", token_count=1))
        db.add(ConversationSummary(conversation_id=cid, summary_text="sum"))
        db.commit()
    finally:
        db.close()
    return cid


def _rows_of(user_email):
    db = SessionLocal()
    try:
        u = db.query(User).filter(User.email == user_email).first()
        if not u:
            return None
        cids = [c.id for c in db.query(Conversation).filter(Conversation.user_id == u.id)]
        return {
            "chats": len(cids),
            "messages": db.query(Message).filter(Message.conversation_id.in_(cids)).count(),
            "entities": db.query(Entity).filter((Entity.user_id == u.id) | (Entity.conversation_id.in_(cids))).count(),
            "triples": db.query(KGTriple).filter(KGTriple.conversation_id.in_(cids)).count(),
            "summaries": db.query(ConversationSummary).filter(ConversationSummary.conversation_id.in_(cids)).count(),
            "personas": db.query(Persona).filter(Persona.owner_id == u.id).count(),
        }
    finally:
        db.close()


def test_delete_account_removes_everything_it_owns_and_nothing_else(client, user, other_user):
    _fill(client, user, "a")
    _fill(client, other_user, "b")
    before_other = _rows_of(other_user["email"])
    assert all(v >= 1 for v in before_other.values()), before_other

    assert client.delete("/api/auth/me?confirm=DELETE", headers=user["headers"]).status_code == 200

    assert _rows_of(user["email"]) is None  # the account is gone
    db = SessionLocal()
    try:
        # no orphans anywhere: every history row still points at a live entity, every entity / triple at a live chat or user
        assert db.query(EntityHistory).filter(~EntityHistory.entity_id.in_(db.query(Entity.id))).count() == 0
        assert db.query(KGTriple).filter(~KGTriple.conversation_id.in_(db.query(Conversation.id))).count() == 0
        assert db.query(Message).filter(~Message.conversation_id.in_(db.query(Conversation.id))).count() == 0
        assert db.query(Entity).filter(Entity.user_id.isnot(None), ~Entity.user_id.in_(db.query(User.id))).count() == 0
    finally:
        db.close()
    assert _rows_of(other_user["email"]) == before_other  # the other user's data is untouched
    assert client.get("/api/auth/me", headers=other_user["headers"]).status_code == 200


def test_delete_account_needs_the_confirm_word(client, user):
    assert client.delete("/api/auth/me", headers=user["headers"]).status_code == 400
    assert client.get("/api/auth/me", headers=user["headers"]).status_code == 200
