from backend.app.core.database import SessionLocal
from backend.app.models.db_models import Message


def _turn(conv_id):
    """One user message and one reply saved straight in the database; returns (user id, reply id)."""
    db = SessionLocal()
    try:
        u = Message(conversation_id=conv_id, role="user", content="hi", token_count=1)
        db.add(u)
        db.flush()
        a = Message(conversation_id=conv_id, role="assistant", content="hello", token_count=1)
        db.add(a)
        db.commit()
        return u.id, a.id
    finally:
        db.close()


def _rate(client, user, conv_id, mid, value):
    return client.put(f"/api/conversations/{conv_id}/messages/{mid}/feedback", headers=user["headers"], json={"value": value})


def test_a_thumb_is_saved_changed_and_taken_back(client, user, conv):
    _, reply = _turn(conv["id"])
    assert _rate(client, user, conv["id"], reply, "up").json()["feedback"] == "up"
    listed = client.get(f"/api/conversations/{conv['id']}/messages", headers=user["headers"]).json()
    assert [m["feedback"] for m in listed] == [None, "up"]
    assert _rate(client, user, conv["id"], reply, "down").json()["feedback"] == "down"
    assert _rate(client, user, conv["id"], reply, None).json()["feedback"] is None
    detail = client.get(f"/api/conversations/{conv['id']}", headers=user["headers"]).json()
    assert detail["messages"][1]["feedback"] is None


def test_only_replies_can_be_rated_and_only_up_or_down(client, user, conv):
    asked, reply = _turn(conv["id"])
    assert _rate(client, user, conv["id"], asked, "up").status_code == 400
    assert _rate(client, user, conv["id"], reply, "great").status_code == 422
    assert _rate(client, user, conv["id"], "no-such-id", "up").status_code == 404


def test_nobody_else_can_rate_my_replies(client, user, other_user, conv):
    _, reply = _turn(conv["id"])
    assert _rate(client, other_user, conv["id"], reply, "up").status_code == 404
    assert client.put(f"/api/conversations/{conv['id']}/messages/{reply}/feedback", json={"value": "up"}).status_code == 401
    listed = client.get(f"/api/conversations/{conv['id']}/messages", headers=user["headers"]).json()
    assert listed[1]["feedback"] is None


def test_a_reply_cannot_be_rated_through_another_chat(client, user, conv):
    _, reply = _turn(conv["id"])
    other = client.post("/api/conversations", headers=user["headers"], json={"title": "second"}).json()
    assert _rate(client, user, other["id"], reply, "up").status_code == 404


def test_the_export_includes_the_thumb(client, user, conv):
    _, reply = _turn(conv["id"])
    _rate(client, user, conv["id"], reply, "down")
    ex = client.get(f"/api/conversations/{conv['id']}/export", headers=user["headers"]).json()
    assert [t["feedback"] for t in ex["transcript"]] == [None, "down"]
