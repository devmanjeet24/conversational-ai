import uuid


def _email():
    return f"{uuid.uuid4().hex[:10]}@example.com"


def test_login_locks_after_five_wrong_passwords(client):
    email = _email()
    assert client.post("/api/auth/register", json={"email": email, "password": "Passw0rd!x"}).status_code == 201
    for _ in range(5):
        assert client.post("/api/auth/login", json={"email": email, "password": "wrong"}).status_code == 401
    locked = client.post("/api/auth/login", json={"email": email, "password": "Passw0rd!x"})
    assert locked.status_code == 429
    assert int(locked.headers["retry-after"]) > 0
    # a different account is not affected
    other = _email()
    client.post("/api/auth/register", json={"email": other, "password": "Passw0rd!x"})
    assert client.post("/api/auth/login", json={"email": other, "password": "Passw0rd!x"}).status_code == 200


def test_a_good_login_clears_earlier_failures(client):
    email = _email()
    client.post("/api/auth/register", json={"email": email, "password": "Passw0rd!x"})
    for _ in range(4):
        client.post("/api/auth/login", json={"email": email, "password": "wrong"})
    assert client.post("/api/auth/login", json={"email": email, "password": "Passw0rd!x"}).status_code == 200
    for _ in range(4):
        assert client.post("/api/auth/login", json={"email": email, "password": "wrong"}).status_code == 401


def test_sign_ups_are_limited_per_address(client, monkeypatch):
    from backend.app.core.config import settings
    from backend.app.core.rate_limit import register_limiter
    monkeypatch.setattr(settings, "REGISTER_RATE_LIMIT", 20)
    monkeypatch.setattr(register_limiter, "max_failures", 20)
    codes = [client.post("/api/auth/register", json={"email": _email(), "password": "Passw0rd!x"}).status_code for _ in range(21)]
    assert codes[:20] == [201] * 20 and codes[20] == 429


def test_cors_allows_the_frontend_but_not_other_sites(client):
    ask = lambda origin: client.options("/api/conversations", headers={"Origin": origin, "Access-Control-Request-Method": "GET"})
    assert ask("http://localhost:5173").headers.get("access-control-allow-origin") == "http://localhost:5173"
    assert ask("https://evil.example").headers.get("access-control-allow-origin") is None


def test_sign_ups_are_not_limited_while_debug_is_on(client):
    # the e2e browser tests rely on this: they create many accounts from one machine
    codes = [client.post("/api/auth/register", json={"email": _email(), "password": "Passw0rd!x"}).status_code for _ in range(25)]
    assert set(codes) == {201}
