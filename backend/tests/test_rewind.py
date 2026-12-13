from datetime import datetime, timedelta, timezone

from backend.app.core.database import SessionLocal
from backend.app.models.db_models import ConversationSummary, Entity, EntityHistory, KGTriple, Message

T0 = datetime(2026, 1, 1, tzinfo=timezone.utc)


def _turns(conv_id, n):
    """n turns (user + assistant each), 1 second apart. Returns [(user_id, assistant_id), ...]."""
    db = SessionLocal()
    ids = []
    try:
        for i in range(n):
            u = Message(conversation_id=conv_id, role="user", content=f"question {i}", token_count=2, created_at=T0 + timedelta(seconds=2 * i))
            a = Message(conversation_id=conv_id, role="assistant", content=f"answer {i}", token_count=2, created_at=T0 + timedelta(seconds=2 * i + 1))
            db.add_all([u, a])
            db.flush()
            ids.append((u.id, a.id))
        db.commit()
    finally:
        db.close()
    return ids


def _rewind(client, user, conv_id, message_id):
    return client.delete(f"/api/conversations/{conv_id}/messages/from/{message_id}", headers=user["headers"])


def _contents(client, user, conv_id):
    return [m["content"] for m in client.get(f"/api/conversations/{conv_id}/messages", headers=user["headers"]).json()]


def test_deletes_that_message_and_everything_after_it(client, user, conv):
    ids = _turns(conv["id"], 4)
    r = _rewind(client, user, conv["id"], ids[2][0])  # the 3rd question
    assert r.status_code == 200 and r.json()["deleted_messages"] == 4
    assert _contents(client, user, conv["id"]) == ["question 0", "answer 0", "question 1", "answer 1"]


def test_rewinding_to_the_first_message_empties_the_chat(client, user, conv):
    ids = _turns(conv["id"], 2)
    assert _rewind(client, user, conv["id"], ids[0][0]).json()["deleted_messages"] == 4
    assert _contents(client, user, conv["id"]) == []


def test_rewinding_to_a_reply_keeps_the_question_before_it(client, user, conv):
    ids = _turns(conv["id"], 2)
    assert _rewind(client, user, conv["id"], ids[1][1]).json()["deleted_messages"] == 1
    assert _contents(client, user, conv["id"])[-1] == "question 1"


def test_unknown_message_or_a_message_of_another_chat_is_404_and_deletes_nothing(client, user, conv):
    other = client.post("/api/conversations", headers=user["headers"], json={"title": "other"}).json()
    ids = _turns(conv["id"], 1)
    other_ids = _turns(other["id"], 1)
    assert _rewind(client, user, conv["id"], "no-such-message").status_code == 404
    assert _rewind(client, user, conv["id"], other_ids[0][0]).status_code == 404
    assert len(_contents(client, user, conv["id"])) == 2 and len(_contents(client, user, other["id"])) == 2
    assert ids  # keeps the linter quiet


def test_someone_elses_chat_cannot_be_rewound(client, user, other_user, conv):
    ids = _turns(conv["id"], 1)
    assert _rewind(client, other_user, conv["id"], ids[0][0]).status_code in (403, 404)
    assert len(_contents(client, user, conv["id"])) == 2
    assert client.delete(f"/api/conversations/{conv['id']}/messages/from/{ids[0][0]}").status_code == 401


def test_graph_triples_from_removed_messages_are_taken_back(client, user, conv):
    ids = _turns(conv["id"], 3)
    db = SessionLocal()
    try:
        db.add_all([
            KGTriple(conversation_id=conv["id"], subject="Alice", predicate="leads", object="Falcon", source_message_id=ids[0][0]),
            KGTriple(conversation_id=conv["id"], subject="Bob", predicate="works_at", object="Acme", source_message_id=ids[1][0]),
            KGTriple(conversation_id=conv["id"], subject="Carol", predicate="knows", object="Dan", source_message_id=ids[2][0]),
            KGTriple(conversation_id=conv["id"], subject="Typed", predicate="by", object="hand", source_message_id=None),
        ])
        db.commit()
    finally:
        db.close()
    assert _rewind(client, user, conv["id"], ids[1][0]).json()["removed_triples"] == 2
    db = SessionLocal()
    try:
        left = {t.subject for t in db.query(KGTriple).filter(KGTriple.conversation_id == conv["id"])}
    finally:
        db.close()
    assert left == {"Alice", "Typed"}  # a hand-added triple has no source message and stays


def test_entities_go_back_to_what_the_kept_messages_said(client, user, conv):
    ids = _turns(conv["id"], 3)
    db = SessionLocal()
    try:
        # Alice: v1 from turn 0, v2 from turn 1, v3 from turn 2.  Zed: learned only in turn 2.  Manual: added by hand.
        alice = Entity(conversation_id=conv["id"], name="Alice", entity_type="person", description="v1; v2; v3", message_count=3, user_id=None)
        zed = Entity(conversation_id=conv["id"], name="Zed", entity_type="person", description="only turn 2", message_count=1)
        manual = Entity(conversation_id=conv["id"], name="Manual", entity_type="other", description="by hand", message_count=1)
        db.add_all([alice, zed, manual])
        db.flush()
        db.add_all([
            EntityHistory(entity_id=alice.id, version=1, description_snapshot="v1", source_message_id=ids[0][0]),
            EntityHistory(entity_id=alice.id, version=2, description_snapshot="v1; v2", source_message_id=ids[1][0]),
            EntityHistory(entity_id=alice.id, version=3, description_snapshot="v1; v2; v3", source_message_id=ids[2][0]),
            EntityHistory(entity_id=zed.id, version=1, description_snapshot="only turn 2", source_message_id=ids[2][0]),
        ])
        db.commit()
    finally:
        db.close()
    r = _rewind(client, user, conv["id"], ids[2][0]).json()
    assert r["removed_entities"] == 1 and r["reverted_entities"] == 1
    db = SessionLocal()
    try:
        names = {e.name: e for e in db.query(Entity).filter(Entity.conversation_id == conv["id"])}
        assert set(names) == {"Alice", "Manual"}
        assert names["Alice"].description == "v1; v2" and names["Alice"].message_count == 2
        assert [h.version for h in sorted(names["Alice"].history, key=lambda h: h.version)] == [1, 2]
        assert names["Manual"].description == "by hand"
        assert db.query(EntityHistory).filter(~EntityHistory.entity_id.in_(db.query(Entity.id))).count() == 0
    finally:
        db.close()


def test_a_summary_that_covers_removed_messages_is_dropped_but_an_older_one_is_kept(client, user, conv):
    ids = _turns(conv["id"], 4)
    db = SessionLocal()
    try:
        db.add(ConversationSummary(conversation_id=conv["id"], summary_text="covers turns 0-1", last_summarized_message_id=ids[1][0]))
        db.commit()
    finally:
        db.close()
    assert _rewind(client, user, conv["id"], ids[3][0]).json()["summary_reset"] == 0  # cut after the summary: it stays
    assert _rewind(client, user, conv["id"], ids[1][0]).json()["summary_reset"] == 1  # cut at/before it: it may hold removed facts
    db = SessionLocal()
    try:
        assert db.query(ConversationSummary).filter(ConversationSummary.conversation_id == conv["id"]).count() == 0
    finally:
        db.close()


def test_other_chats_memory_is_not_touched(client, user, conv):
    other = client.post("/api/conversations", headers=user["headers"], json={"title": "other"}).json()
    ids = _turns(conv["id"], 1)
    other_ids = _turns(other["id"], 1)
    db = SessionLocal()
    try:
        db.add(KGTriple(conversation_id=other["id"], subject="Keep", predicate="me", object="safe", source_message_id=other_ids[0][0]))
        db.commit()
    finally:
        db.close()
    _rewind(client, user, conv["id"], ids[0][0])
    db = SessionLocal()
    try:
        assert db.query(KGTriple).filter(KGTriple.conversation_id == other["id"]).count() == 1
    finally:
        db.close()
