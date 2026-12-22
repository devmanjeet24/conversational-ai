"""Backend test setup.

Every test runs against a throw-away SQLite file and a fake AI, so the real Neon database is never touched and no
Gemini/Groq call (or cost) is made. The environment is set BEFORE the app is imported, because settings are read at import time.
"""
import os
import tempfile
import uuid

_tmp = tempfile.mkdtemp(prefix="cai-tests-")
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp}/test.db"
os.environ["JWT_SECRET_KEY"] = "test-secret-key-test-secret-key-test-secret"
os.environ["GEMINI_API_KEY"] = ""
os.environ["GROQ_API_KEY"] = ""
os.environ["DEBUG"] = "True"
os.environ["EMAIL_BACKEND"] = "memory"
os.environ["FRONTEND_URL"] = "http://localhost:5173"
os.environ["CORS_ORIGINS"] = "http://localhost:5173"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from backend.app.main import app  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:  # runs startup: creates tables, seeds the built-in personas
        yield c


def _register(client, name="Tester"):
    email = f"{uuid.uuid4().hex[:10]}@example.com"
    r = client.post("/api/auth/register", json={"email": email, "password": "Passw0rd!x", "name": name})
    assert r.status_code == 201, r.text
    body = r.json()
    client.cookies.clear()  # registering sets the login cookie; tests send their token in a header and must otherwise be anonymous
    return {"email": email, "headers": {"Authorization": f"Bearer {body['access_token']}"}}


@pytest.fixture()
def user(client):
    return _register(client)


@pytest.fixture()
def other_user(client):
    return _register(client, "Other")


@pytest.fixture()
def conv(client, user):
    r = client.post("/api/conversations", headers=user["headers"], json={"title": "t"})
    assert r.status_code == 201, r.text
    return r.json()


@pytest.fixture(autouse=True)
def _no_leftover_cookies(client):
    client.cookies.clear()
    yield
    client.cookies.clear()


@pytest.fixture(autouse=True)
def _fresh_rate_limits():
    from backend.app.core.mailer import outbox
    from backend.app.core.rate_limit import forgot_limiter, login_limiter, register_limiter, reset_limiter
    login_limiter.clear()
    register_limiter.clear()
    forgot_limiter.clear()
    reset_limiter.clear()
    outbox.clear()
    yield


@pytest.fixture()
def fake_embedder(monkeypatch):
    """Replaces the Gemini embedding calls with the offline fake: no key, no network, no cost. Counts the calls it gets."""
    from backend.app.core.config import settings
    from backend.app.llm.embeddings import embedder
    from tests.rag_helpers import fake_embed

    calls = {"documents": [], "query": []}

    async def docs(texts):
        calls["documents"].append(list(texts))
        return [fake_embed(t) for t in texts]

    async def query(text):
        calls["query"].append(text)
        return fake_embed(text)

    monkeypatch.setattr(settings, "GEMINI_API_KEY", "fake-key-for-tests")
    monkeypatch.setattr(embedder, "embed_documents", docs)
    monkeypatch.setattr(embedder, "embed_query", query)
    return calls
