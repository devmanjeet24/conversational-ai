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


def _needs(item, name, seen=None):
    """Every fixture a test asks for by name, and the ones those ask for (not the automatic ones, which every test gets)."""
    seen = set() if seen is None else seen
    if name not in seen:
        seen.add(name)
        for d in item._fixtureinfo.name2fixturedefs.get(name, ())[-1:]:
            for n in d.argnames:
                _needs(item, n, seen)
    return seen


def pytest_collection_modifyitems(items):
    """Marks every test "unit" or "integration", so nobody has to remember to. Run one kind with:  pytest -m unit"""
    for item in items:
        if item.get_closest_marker("unit") or item.get_closest_marker("integration"):
            continue  # a test may say it itself
        needs = set()
        for name in item._fixtureinfo.argnames:
            _needs(item, name, needs)
        item.add_marker("integration" if "client" in needs else "unit")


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


# ---- tool calling (REASON step). Off by default in every test, so the older tests keep seeing the plain chat; the tool tests turn it on.
@pytest.fixture(autouse=True)
def _tools_off(monkeypatch):
    from backend.app.core.config import settings
    monkeypatch.setattr(settings, "TOOLS_ENABLED", False)


class ScriptedChat:
    """A fake Gemini chat model that follows a script, one entry per model call (round).
    Entry: {"text": "...", "tools": [("calculator", {"expression": "1+1"})], "raise": Exception(...), "delay": seconds}.
    Records what it was sent: .rounds[i] = {"bound": tools were offered?, "messages": [...]}."""

    def __init__(self, script):
        self.script = list(script)
        self.rounds = []
        self.specs = None

    def bind_tools(self, specs, **kw):
        bound = _BoundScripted(self)
        self.specs = specs
        return bound

    def astream(self, messages):
        return self._run(messages, bound=False)

    async def _run(self, messages, bound):
        import asyncio
        import json
        from langchain_core.messages import AIMessageChunk

        self.rounds.append({"bound": bound, "messages": list(messages)})
        assert self.script, "the scripted model was asked for more rounds than the script has"
        step = self.script.pop(0)
        if step.get("delay"):
            await asyncio.sleep(step["delay"])
        if step.get("raise"):
            raise step["raise"]
        for word in (step.get("text") or "").split(" "):
            if word:
                yield AIMessageChunk(content=word + " ")
        for i, (name, args) in enumerate(step.get("tools") or []):
            yield AIMessageChunk(content="", tool_call_chunks=[{"name": name, "args": json.dumps(args), "id": f"call_{len(self.rounds)}_{i}", "index": i}])
        yield AIMessageChunk(content="", usage_metadata={"input_tokens": 100, "output_tokens": 10, "total_tokens": 110})


class _BoundScripted:
    def __init__(self, owner):
        self.owner = owner

    def astream(self, messages):
        return self.owner._run(messages, bound=True)


@pytest.fixture()
def scripted(monkeypatch):
    """scripted([...]) -> the fake model, with tools switched on and the real Gemini replaced by it."""
    from backend.app.core.config import settings
    from backend.app.llm.client import llm_client

    def make(script):
        fake = ScriptedChat(script)
        monkeypatch.setattr(settings, "TOOLS_ENABLED", True)
        monkeypatch.setattr(llm_client, "get_primary_llm", lambda temperature=0.7: fake)
        return fake

    return make
