import pytest

from backend.app.core.config import settings
from backend.app.core.database import SessionLocal
from backend.app.core.rate_limit import shared_limiter
from backend.app.models.db_models import Attachment, Message


@pytest.fixture(autouse=True)
def _reset():
    shared_limiter.clear()


def _turn(conv_id, q="What is the capital of France?", a="Paris."):
    db = SessionLocal()
    try:
        u = Message(conversation_id=conv_id, role="user", content=q, token_count=3, feedback=None)
        db.add(u)
        db.flush()
        db.add(Message(conversation_id=conv_id, role="assistant", content=a, token_count=2, feedback="up"))
        db.commit()
        return u.id
    finally:
        db.close()


def share(client, user, conv_id):
    return client.post(f"/api/conversations/{conv_id}/share", headers=user["headers"])


def test_sharing_creates_a_long_random_link_and_asking_again_gives_the_same_one(client, user, conv):
    assert client.get(f"/api/conversations/{conv['id']}/share", headers=user["headers"]).json() == {"shared": False, "token": None, "shared_at": None}
    first = share(client, user, conv["id"]).json()
    assert first["shared"] is True and len(first["token"]) >= 30 and first["shared_at"]
    assert share(client, user, conv["id"]).json()["token"] == first["token"]
    assert client.get(f"/api/conversations/{conv['id']}/share", headers=user["headers"]).json()["token"] == first["token"]
    other = client.post("/api/conversations", headers=user["headers"], json={"title": "b"}).json()
    assert share(client, user, other["id"]).json()["token"] != first["token"]


def test_anyone_can_read_a_shared_chat_without_logging_in_but_only_what_was_said(client, user, conv):
    uid = _turn(conv["id"])
    db = SessionLocal()
    try:
        db.add(Attachment(user_id=client.get("/api/auth/me", headers=user["headers"]).json()["id"], message_id=uid, filename="secret.pdf", mime="application/pdf",
                          kind="text", size_bytes=5, token_count=3, extracted_text="TOP SECRET TEXT"))
        db.commit()
    finally:
        db.close()
    token = share(client, user, conv["id"]).json()["token"]
    r = client.get(f"/api/shared/{token}")  # no Authorization header
    assert r.status_code == 200
    body = r.json()
    assert body["title"] == "t" and body["persona_name"]
    assert [(m["role"], m["content"]) for m in body["messages"]] == [("user", "What is the capital of France?"), ("assistant", "Paris.")]
    assert body["messages"][0]["attachments"] == [{"filename": "secret.pdf", "kind": "text"}]
    text = r.text
    for private in ("TOP SECRET TEXT", user["email"], "feedback", "token_count", "user_id", "conversation_id"):
        assert private not in text, private
    assert r.headers["cache-control"] == "no-store" and "noindex" in r.headers["x-robots-tag"] and r.headers["referrer-policy"] == "no-referrer"


def test_new_messages_show_up_on_the_same_link(client, user, conv):
    token = share(client, user, conv["id"]).json()["token"]
    assert client.get(f"/api/shared/{token}").json()["messages"] == []
    _turn(conv["id"], "later", "answer")
    assert [m["content"] for m in client.get(f"/api/shared/{token}").json()["messages"]] == ["later", "answer"]


def test_stopping_the_share_kills_the_link_and_a_new_one_is_different(client, user, conv):
    old = share(client, user, conv["id"]).json()["token"]
    stopped = client.delete(f"/api/conversations/{conv['id']}/share", headers=user["headers"]).json()
    assert stopped == {"shared": False, "token": None, "shared_at": None}
    assert client.get(f"/api/shared/{old}").status_code == 404
    new = share(client, user, conv["id"]).json()["token"]
    assert new != old and client.get(f"/api/shared/{old}").status_code == 404 and client.get(f"/api/shared/{new}").status_code == 200


def test_an_unknown_link_and_a_stopped_link_answer_the_same(client, user, conv):
    token = share(client, user, conv["id"]).json()["token"]
    client.delete(f"/api/conversations/{conv['id']}/share", headers=user["headers"])
    a, b = client.get(f"/api/shared/{token}"), client.get("/api/shared/" + "x" * 32)
    assert (a.status_code, a.json()) == (b.status_code, b.json()) == (404, a.json())
    assert client.get("/api/shared/short").status_code == 404


def test_deleting_the_chat_ends_the_link(client, user, conv):
    token = share(client, user, conv["id"]).json()["token"]
    assert client.delete(f"/api/conversations/{conv['id']}", headers=user["headers"]).status_code == 200
    assert client.get(f"/api/shared/{token}").status_code == 404


def test_only_the_owner_can_manage_the_link(client, user, other_user, conv):
    token = share(client, user, conv["id"]).json()["token"]
    for method in ("get", "post", "delete"):
        r = getattr(client, method)(f"/api/conversations/{conv['id']}/share", headers=other_user["headers"])
        assert r.status_code == 404, method
        assert getattr(client, method)(f"/api/conversations/{conv['id']}/share").status_code == 401
    assert client.get(f"/api/shared/{token}").status_code == 200  # the other user's attempts changed nothing


def test_the_link_is_not_shown_in_chat_lists_or_details(client, user, conv):
    token = share(client, user, conv["id"]).json()["token"]
    for path in ("/api/conversations", f"/api/conversations/{conv['id']}", f"/api/conversations/{conv['id']}/export"):
        assert token not in client.get(path, headers=user["headers"]).text, path


def test_guessing_links_is_throttled(client):
    for _ in range(30):
        assert client.get("/api/shared/" + "g" * 32).status_code == 404
    assert client.get("/api/shared/" + "g" * 32).status_code == 429


def test_sharing_works_with_email_verification_on(client, user, conv, monkeypatch):
    # the public page needs no account at all; managing the link needs a verified one
    token = share(client, user, conv["id"]).json()["token"]
    monkeypatch.setattr(settings, "REQUIRE_EMAIL_VERIFICATION", "true")
    assert client.get(f"/api/shared/{token}").status_code == 200
