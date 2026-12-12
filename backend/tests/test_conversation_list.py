from sqlalchemy import event

from backend.app.core.database import SessionLocal, engine
from backend.app.models.db_models import Message


def _add_messages(conv_id, n):
    db = SessionLocal()
    try:
        for i in range(n):
            db.add(Message(conversation_id=conv_id, role="user" if i % 2 == 0 else "assistant", content=f"m{i}", token_count=1))
        db.commit()
    finally:
        db.close()


def test_list_reports_message_counts(client, user):
    a = client.post("/api/conversations", headers=user["headers"], json={"title": "a"}).json()
    b = client.post("/api/conversations", headers=user["headers"], json={"title": "b"}).json()
    _add_messages(a["id"], 3)
    rows = {c["id"]: c["message_count"] for c in client.get("/api/conversations", headers=user["headers"]).json()}
    assert rows[a["id"]] == 3
    assert rows[b["id"]] == 0


def test_list_uses_a_constant_number_of_queries(client, user):
    for i in range(8):
        c = client.post("/api/conversations", headers=user["headers"], json={"title": f"c{i}"}).json()
        _add_messages(c["id"], 2)
    seen = []
    listener = lambda conn, cur, stmt, params, ctx, many: seen.append(stmt)
    event.listen(engine, "before_cursor_execute", listener)
    try:
        assert len(client.get("/api/conversations", headers=user["headers"]).json()) == 8
    finally:
        event.remove(engine, "before_cursor_execute", listener)
    assert len(seen) <= 4, f"{len(seen)} queries for 8 chats (N+1 again?)"
