"""The website logs in with an httpOnly cookie. API clients may still send the token in a header."""
import uuid

import pytest

from backend.app.core.config import settings
from backend.app.core.security import SESSION_COOKIE

PW = "Passw0rd!x"
CSRF = {"X-Requested-With": "cai"}


def _signup(client, email=None):
    email = email or f"cookie-{uuid.uuid4().hex[:8]}@example.com"
    r = client.post("/api/auth/register", json={"email": email, "password": PW, "name": "Cookie"})
    assert r.status_code == 201, r.text
    r.email = email
    return r


def test_register_and_login_set_an_httponly_cookie(client):
    r = r0 = _signup(client)
    sc = r.headers["set-cookie"]
    assert sc.startswith(f"{SESSION_COOKIE}=")
    assert "HttpOnly" in sc and "SameSite=lax" in sc and "Path=/" in sc and "Max-Age=" in sc
    assert "Secure" not in sc  # DEBUG (local development) is plain http
    client.cookies.clear()
    r = client.post("/api/auth/login", json={"email": r0.email, "password": PW})
    assert r.status_code == 200 and SESSION_COOKIE in r.headers["set-cookie"]


def test_the_cookie_alone_signs_you_in_and_no_cookie_does_not(client):
    s = _signup(client)
    assert client.get("/api/auth/me").json()["email"] == s.email
    client.cookies.clear()
    assert client.get("/api/auth/me").status_code == 401


def test_changing_something_with_only_the_cookie_needs_the_extra_header(client):
    _signup(client)
    assert client.patch("/api/auth/me", json={"name": "New"}).status_code == 403  # what another website's form could send
    assert client.post("/api/conversations", json={"title": "x"}).status_code == 403
    assert client.patch("/api/auth/me", json={"name": "New"}, headers={"X-Requested-With": "something-else"}).status_code == 403
    r = client.patch("/api/auth/me", json={"name": "New"}, headers=CSRF)
    assert r.status_code == 200 and r.json()["name"] == "New"
    assert client.post("/api/conversations", json={"title": "x"}, headers=CSRF).status_code == 201
    assert client.get("/api/conversations").status_code == 200  # reading needs no extra header


def test_a_token_in_the_header_still_works_without_the_extra_header(client):
    token = _signup(client).json()["access_token"]
    client.cookies.clear()
    r = client.post("/api/conversations", json={"title": "x"}, headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 201


def test_the_header_wins_over_a_cookie_of_somebody_else(client):
    sa = _signup(client)
    a = sa.json()["access_token"]
    client.cookies.clear()
    _signup(client)  # now the jar holds b's cookie
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {a}"}).json()
    assert me["email"] == sa.email


def test_session_swaps_a_valid_old_token_for_the_cookie(client):
    s = _signup(client)
    token = s.json()["access_token"]
    client.cookies.clear()
    r = client.post("/api/auth/session", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200 and r.json()["email"] == s.email
    assert "HttpOnly" in r.headers["set-cookie"]
    assert client.get("/api/auth/me").status_code == 200


@pytest.mark.parametrize("headers", [{}, {"Authorization": "Bearer nonsense"}])
def test_session_refuses_a_missing_or_bad_token(client, headers):
    client.cookies.clear()
    r = client.post("/api/auth/session", headers=headers)
    assert r.status_code == 401 and "set-cookie" not in r.headers


def test_session_does_not_take_the_cookie_as_proof(client):
    _signup(client)  # the cookie is in the jar, but /session only trades a header token
    assert client.post("/api/auth/session").status_code == 401


def test_a_cookie_from_before_a_password_reset_stops_working(client):
    from backend.app.core.database import SessionLocal
    from backend.app.models.db_models import User
    s = _signup(client)
    assert client.get("/api/auth/me").status_code == 200
    db = SessionLocal()
    try:
        u = db.query(User).filter(User.email == s.email).first()
        u.token_version = (u.token_version or 0) + 1
        db.commit()
    finally:
        db.close()
    assert client.get("/api/auth/me").status_code == 401


def test_logout_removes_the_cookie_and_works_when_not_signed_in(client):
    _signup(client)
    r = client.post("/api/auth/logout")
    assert r.status_code == 200
    assert "Max-Age=0" in r.headers["set-cookie"] or "expires=" in r.headers["set-cookie"].lower()
    assert client.get("/api/auth/me").status_code == 401
    assert client.post("/api/auth/logout").status_code == 200


def test_deleting_the_account_clears_the_cookie(client):
    _signup(client)
    r = client.delete("/api/auth/me?confirm=DELETE", headers=CSRF)
    assert r.status_code == 200 and SESSION_COOKIE in r.headers["set-cookie"]
    assert client.get("/api/auth/me").status_code == 401


def test_the_cookie_is_secure_outside_development(client, monkeypatch):
    monkeypatch.setattr(settings, "DEBUG", False)
    s = _signup(client)
    assert "Secure" in s.headers["set-cookie"]
    client.cookies.clear()
    monkeypatch.setattr(settings, "DEBUG", True)
    monkeypatch.setattr(settings, "COOKIE_SAMESITE", "none")  # across domains: browsers insist on Secure
    sc = client.post("/api/auth/login", json={"email": s.email, "password": PW}).headers["set-cookie"]
    assert "Secure" in sc and "SameSite=none" in sc


def test_cors_allows_credentials_only_for_named_origins(client):
    r = client.options("/api/auth/me", headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "x-requested-with"})
    assert r.headers.get("access-control-allow-credentials") == "true"
    assert r.headers.get("access-control-allow-origin") == "http://localhost:5173"
    r = client.get("/api/auth/me", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in r.headers  # another website cannot read the answer
