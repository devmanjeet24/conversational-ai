import re
from datetime import datetime, timedelta, timezone

from backend.app.core.config import settings
from backend.app.core.database import SessionLocal
from backend.app.core.mailer import outbox
from backend.app.models.db_models import AuthToken

NEW = "BrandNew#Pass9"


def _forgot(client, email):
    return client.post("/api/auth/forgot-password", json={"email": email})


def _token_from_mail():
    assert len(outbox) == 1, outbox
    m = re.search(r"/reset-password\?token=([A-Za-z0-9_-]+)", outbox[0].body)
    assert m, outbox[0].body
    return m.group(1)


def _reset(client, token, password=NEW):
    return client.post("/api/auth/reset-password", json={"token": token, "password": password})


def _login(client, email, password):
    return client.post("/api/auth/login", json={"email": email, "password": password})


def test_full_flow_old_password_stops_and_new_one_works(client, user):
    assert _forgot(client, user["email"]).status_code == 200
    assert outbox[0].to == user["email"]
    r = _reset(client, _token_from_mail())
    assert r.status_code == 200, r.text
    assert _login(client, user["email"], "Passw0rd!x").status_code == 401
    assert _login(client, user["email"], NEW).status_code == 200


def test_answer_is_the_same_for_unknown_emails_and_sends_nothing(client, user):
    known = _forgot(client, user["email"])
    outbox.clear()
    unknown = _forgot(client, "nobody-here@example.com")
    assert known.status_code == unknown.status_code == 200
    assert known.json() == unknown.json()
    assert outbox == []


def test_link_works_only_once(client, user):
    _forgot(client, user["email"])
    token = _token_from_mail()
    assert _reset(client, token).status_code == 200
    again = _reset(client, token, "Another#Pass77")
    assert again.status_code == 400
    assert _login(client, user["email"], NEW).status_code == 200  # the second try changed nothing


def test_only_the_newest_link_works(client, user):
    _forgot(client, user["email"])
    first = _token_from_mail()
    outbox.clear()
    _forgot(client, user["email"])
    second = _token_from_mail()
    assert _reset(client, first).status_code == 400
    assert _reset(client, second).status_code == 200


def test_expired_link_is_refused(client, user):
    _forgot(client, user["email"])
    token = _token_from_mail()
    db = SessionLocal()
    try:
        db.query(AuthToken).update({AuthToken.expires_at: datetime.now(timezone.utc) - timedelta(seconds=1)})
        db.commit()
    finally:
        db.close()
    r = _reset(client, token)
    assert r.status_code == 400 and "expired" in r.json()["detail"]
    assert _login(client, user["email"], "Passw0rd!x").status_code == 200


def test_garbage_and_weak_passwords_are_refused(client, user):
    assert _reset(client, "x" * 43).status_code == 400
    assert _reset(client, "short").status_code == 422  # token too short for the schema
    _forgot(client, user["email"])
    token = _token_from_mail()
    assert _reset(client, token, "short").status_code == 422
    assert _reset(client, token).status_code == 200  # a refused weak password did not burn the link


def test_the_database_keeps_only_a_hash_of_the_token(client, user):
    _forgot(client, user["email"])
    token = _token_from_mail()
    db = SessionLocal()
    try:
        rows = db.query(AuthToken).all()
        assert rows and all(token not in r.token_hash and len(r.token_hash) == 64 for r in rows)
    finally:
        db.close()


def test_sessions_from_before_the_reset_are_signed_out(client, user):
    assert client.get("/api/auth/me", headers=user["headers"]).status_code == 200
    _forgot(client, user["email"])
    _reset(client, _token_from_mail())
    assert client.get("/api/auth/me", headers=user["headers"]).status_code == 401
    fresh = _login(client, user["email"], NEW).json()["access_token"]
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {fresh}"}).status_code == 200


def test_resetting_one_account_does_not_touch_another(client, user, other_user):
    _forgot(client, user["email"])
    _reset(client, _token_from_mail())
    assert client.get("/api/auth/me", headers=other_user["headers"]).status_code == 200


def test_forgot_requests_are_rate_limited(client, user, monkeypatch):
    from backend.app.core.rate_limit import forgot_limiter
    monkeypatch.setattr(settings, "FORGOT_RATE_LIMIT", 3)
    monkeypatch.setattr(forgot_limiter, "max_failures", 3)
    assert [_forgot(client, user["email"]).status_code for _ in range(3)] == [200, 200, 200]
    blocked = _forgot(client, user["email"])
    assert blocked.status_code == 429 and "Retry-After" in blocked.headers


def test_wrong_reset_tokens_are_rate_limited(client):
    codes = [_reset(client, f"{'a' * 42}{i % 10}").status_code for i in range(11)]
    assert codes[:10] == [400] * 10 and codes[10] == 429


def test_mail_failure_does_not_break_or_leak(client, user, monkeypatch):
    import backend.app.routers.auth as auth_router

    def boom(*a, **k):
        raise RuntimeError("smtp down")

    monkeypatch.setattr(auth_router, "send_email", boom)
    assert _forgot(client, user["email"]).status_code == 200


def test_google_only_account_can_set_a_password_by_reset(client):
    from backend.app.models.db_models import User
    db = SessionLocal()
    try:
        db.add(User(email="g-only@example.com", name="G", password_hash=None, google_sub="sub-123"))
        db.commit()
    finally:
        db.close()
    _forgot(client, "g-only@example.com")
    assert _reset(client, _token_from_mail()).status_code == 200
    assert _login(client, "g-only@example.com", NEW).status_code == 200


def test_deleting_the_account_removes_its_tokens(client, user):
    uid = client.get("/api/auth/me", headers=user["headers"]).json()["id"]
    _forgot(client, user["email"])
    db = SessionLocal()
    try:
        assert db.query(AuthToken).filter(AuthToken.user_id == uid).count() == 1
        assert client.delete("/api/auth/me?confirm=DELETE", headers=user["headers"]).status_code == 200
        db.expire_all()
        assert db.query(AuthToken).filter(AuthToken.user_id == uid).count() == 0
    finally:
        db.close()
