import re
from datetime import datetime, timedelta, timezone

import pytest

from backend.app.core.config import settings
from backend.app.core.database import SessionLocal
from backend.app.core.mailer import outbox
from backend.app.core.rate_limit import resend_limiter, verify_limiter
from backend.app.models.db_models import AuthToken, User


@pytest.fixture()
def required(monkeypatch):
    monkeypatch.setattr(settings, "REQUIRE_EMAIL_VERIFICATION", "true")
    monkeypatch.setattr(settings, "VERIFY_RESEND_LIMIT", 0)
    verify_limiter.clear()
    resend_limiter.clear()


def _signup(client, name="New"):
    import uuid
    email = f"{uuid.uuid4().hex[:10]}@example.com"
    r = client.post("/api/auth/register", json={"email": email, "password": "Passw0rd!x", "name": name})
    assert r.status_code == 201, r.text
    return email, {"Authorization": f"Bearer {r.json()['access_token']}"}, r.json()["user"]


def _link_token(mail):
    m = re.search(r"/verify-email\?token=([A-Za-z0-9_-]+)", mail.body)
    assert m, mail.body
    return m.group(1)


def test_a_new_account_gets_a_link_and_cannot_use_the_app_until_it_opens_it(client, required):
    email, headers, user = _signup(client)
    assert user["email_verified"] is False and user["needs_verification"] is True
    assert len(outbox) == 1 and outbox[0].to == email and "Confirm your email" in outbox[0].subject
    # The app is closed, the account routes still work
    for path in ("/api/conversations", "/api/personas", "/api/usage", "/api/search?q=hello"):
        r = client.get(path, headers=headers)
        assert r.status_code == 403 and "confirm your email" in r.json()["detail"].lower(), path
    assert client.post("/api/conversations", headers=headers, json={"title": "x"}).status_code == 403
    me = client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200 and me.json()["needs_verification"] is True
    # Open the link (no login needed: it may be another device)
    r = client.post("/api/auth/verify-email", json={"token": _link_token(outbox[0])})
    assert r.status_code == 200 and "confirmed" in r.json()["message"]
    assert client.get("/api/conversations", headers=headers).status_code == 200
    me = client.get("/api/auth/me", headers=headers).json()
    assert me["email_verified"] is True and me["needs_verification"] is False


def test_a_link_works_once_and_a_second_click_is_friendly(client, required):
    _, headers, _ = _signup(client)
    token = _link_token(outbox[0])
    assert client.post("/api/auth/verify-email", json={"token": token}).status_code == 200
    again = client.post("/api/auth/verify-email", json={"token": token})
    assert again.status_code == 200 and "already confirmed" in again.json()["message"]


def test_wrong_and_expired_links_are_refused(client, required):
    _, headers, _ = _signup(client)
    assert client.post("/api/auth/verify-email", json={"token": "x" * 43}).status_code == 400
    db = SessionLocal()
    try:
        db.query(AuthToken).filter(AuthToken.purpose == "verify").update({AuthToken.expires_at: datetime.now(timezone.utc) - timedelta(minutes=1)})
        db.commit()
    finally:
        db.close()
    r = client.post("/api/auth/verify-email", json={"token": _link_token(outbox[0])})
    assert r.status_code == 400 and "invalid or has expired" in r.json()["detail"]
    assert client.get("/api/conversations", headers=headers).status_code == 403


def test_a_reset_link_cannot_verify_and_a_verify_link_cannot_reset(client, required):
    email, headers, _ = _signup(client)
    verify_token = _link_token(outbox[0])
    assert client.post("/api/auth/reset-password", json={"token": verify_token, "password": "NewPassw0rd!x"}).status_code == 400
    client.post("/api/auth/forgot-password", json={"email": email})
    reset_token = re.search(r"token=([A-Za-z0-9_-]+)", outbox[-1].body).group(1)
    assert client.post("/api/auth/verify-email", json={"token": reset_token}).status_code == 400


def test_resend_cancels_the_old_link(client, required):
    _, headers, _ = _signup(client)
    old = _link_token(outbox[0])
    r = client.post("/api/auth/resend-verification", headers=headers)
    assert r.status_code == 200 and len(outbox) == 2
    new = _link_token(outbox[1])
    assert old != new
    assert client.post("/api/auth/verify-email", json={"token": old}).status_code == 400
    assert client.post("/api/auth/verify-email", json={"token": new}).status_code == 200


def test_resend_needs_login_and_is_limited_per_account(client, required, monkeypatch):
    assert client.post("/api/auth/resend-verification").status_code == 401
    monkeypatch.setattr(settings, "VERIFY_RESEND_LIMIT", 2)
    from backend.app.core import rate_limit
    monkeypatch.setattr(rate_limit, "resend_limiter", rate_limit.FailureLimiter(max_failures=2, window_seconds=3600))
    import backend.app.routers.auth as auth_mod
    monkeypatch.setattr(auth_mod, "resend_limiter", rate_limit.resend_limiter)
    _, headers, _ = _signup(client)
    assert client.post("/api/auth/resend-verification", headers=headers).status_code == 200
    assert client.post("/api/auth/resend-verification", headers=headers).status_code == 200
    assert client.post("/api/auth/resend-verification", headers=headers).status_code == 429


def test_resend_for_a_verified_account_sends_nothing(client, required):
    _, headers, _ = _signup(client)
    client.post("/api/auth/verify-email", json={"token": _link_token(outbox[0])})
    outbox.clear()
    r = client.post("/api/auth/resend-verification", headers=headers)
    assert r.status_code == 200 and "already confirmed" in r.json()["message"] and outbox == []


def test_wrong_tokens_are_throttled_per_address(client, required):
    for _ in range(10):
        assert client.post("/api/auth/verify-email", json={"token": "y" * 43}).status_code == 400
    assert client.post("/api/auth/verify-email", json={"token": "y" * 43}).status_code == 429


def test_when_not_required_nothing_changes_and_no_email_is_sent(client, monkeypatch):
    monkeypatch.setattr(settings, "REQUIRE_EMAIL_VERIFICATION", "false")
    _, headers, user = _signup(client)
    assert user["needs_verification"] is False and user["email_verified"] is False
    assert outbox == []
    assert client.get("/api/conversations", headers=headers).status_code == 200


def test_auto_mode_follows_the_email_setup(monkeypatch):
    from backend.app.core.security import email_verification_required
    monkeypatch.setattr(settings, "REQUIRE_EMAIL_VERIFICATION", "auto")
    monkeypatch.setattr(settings, "EMAIL_BACKEND", "console")
    assert email_verification_required() is False
    monkeypatch.setattr(settings, "EMAIL_BACKEND", "resend")
    monkeypatch.setattr(settings, "EMAIL_FROM", "")
    assert email_verification_required() is False  # real email chosen but not set up: do not lock anyone out
    monkeypatch.setattr(settings, "EMAIL_FROM", "A <a@example.com>")
    monkeypatch.setattr(settings, "RESEND_API_KEY", "k")
    assert email_verification_required() is True


def test_a_password_reset_proves_the_email(client, required):
    email, headers, _ = _signup(client)
    client.post("/api/auth/forgot-password", json={"email": email})
    token = re.search(r"/reset-password\?token=([A-Za-z0-9_-]+)", outbox[-1].body).group(1)
    assert client.post("/api/auth/reset-password", json={"token": token, "password": "NewPassw0rd!x"}).status_code == 200
    login = client.post("/api/auth/login", json={"email": email, "password": "NewPassw0rd!x"}).json()
    assert login["user"]["email_verified"] is True and login["user"]["needs_verification"] is False


def test_google_sign_in_proves_the_email(client, required, monkeypatch):
    from google.oauth2 import id_token
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", "cid")
    email, headers, _ = _signup(client)
    monkeypatch.setattr(id_token, "verify_oauth2_token", lambda *a, **k: {"sub": "g-" + email, "email": email, "email_verified": True, "name": "G"})
    r = client.post("/api/auth/google", json={"credential": "x" * 20})
    assert r.status_code == 200 and r.json()["user"]["email_verified"] is True
    fresh = "g-new-" + email
    monkeypatch.setattr(id_token, "verify_oauth2_token", lambda *a, **k: {"sub": fresh, "email": fresh, "email_verified": True, "name": "G2"})
    r = client.post("/api/auth/google", json={"credential": "x" * 20})
    assert r.json()["user"]["email_verified"] is True


def test_the_upgrade_marks_existing_accounts_verified():
    """Adding the column to a database that already has users must not lock them out."""
    from sqlalchemy import create_engine, text
    from backend.app.core import database
    eng = create_engine("sqlite://")
    with eng.begin() as c:
        c.execute(text("CREATE TABLE users (id VARCHAR(36) PRIMARY KEY, email VARCHAR(255), created_at TIMESTAMP)"))
        c.execute(text("INSERT INTO users VALUES ('u1', 'old@example.com', '2025-01-01 10:00:00')"))
    original = database.engine
    database.engine = eng
    try:
        database._add_missing_columns()
    finally:
        database.engine = original
    with eng.begin() as c:
        assert c.execute(text("SELECT email_verified_at FROM users WHERE id = 'u1'")).scalar() == "2025-01-01 10:00:00"


def test_deleting_the_account_removes_its_links(client, required):
    _, headers, user = _signup(client)
    assert client.delete("/api/auth/me?confirm=DELETE", headers=headers).status_code == 200
    db = SessionLocal()
    try:
        assert db.query(AuthToken).filter(AuthToken.user_id == user["id"]).count() == 0
    finally:
        db.close()
