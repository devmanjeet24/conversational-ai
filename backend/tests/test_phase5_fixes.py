"""Phase 5 piece B: regression tests for three small bugs (health status, token audit double count, max output tokens)."""
import logging

import pytest

from backend.app.chains.router import assemble_system_prompt
from backend.app.core import database
from backend.app.core.config import settings
from backend.app.core.context_manager import context_manager, count_tokens
from backend.app.main import app


# ---- /health: 503 when the database is down, and no error text in the answer ----

class _BrokenSession:
    """A session whose database is down. The error text holds things that must never leave the server."""
    def execute(self, *_a, **_k):
        raise RuntimeError("connection to server at db-secret-host.neon.tech failed: password authentication failed for user admin_x")

    def close(self):
        pass


@pytest.fixture
def db_down():
    app.dependency_overrides[database.get_db] = lambda: _BrokenSession()
    yield
    app.dependency_overrides.pop(database.get_db, None)


def test_health_is_200_when_the_database_answers(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "online" and r.json()["database"] == "healthy"


def test_health_is_503_when_the_database_is_down(client, db_down):
    r = client.get("/health")
    assert r.status_code == 503
    assert r.json()["status"] == "degraded" and r.json()["database"] == "unavailable"


def test_health_503_never_shows_the_database_error(client, db_down, caplog):
    with caplog.at_level(logging.INFO):
        r = client.get("/health")
    for secret in ("db-secret-host", "neon.tech", "admin_x", "password", "connection to server"):
        assert secret not in r.text
        assert secret not in caplog.text
    assert "RuntimeError" not in r.text
    assert "RuntimeError" in caplog.text  # the log keeps only the kind of error


# ---- token audit: the memory is counted once ----

MEMORY = "Summary of the chat so far: " + " ".join(f"fact{i} about the project and its goals" for i in range(120))


def test_memory_is_counted_once_in_the_audit():
    full = assemble_system_prompt("You are a helpful assistant.", "small_talk", MEMORY, "")
    audit = context_manager.calculate_token_breakdown(full, MEMORY, [], "c1")
    memory_tokens = count_tokens(MEMORY)
    assert audit["memory_tokens"] == memory_tokens
    # system + memory together are the whole prompt (a few tokens of blank lines may differ), NOT the prompt plus the memory again
    assert abs(audit["system_prompt_tokens"] + audit["memory_tokens"] - count_tokens(full)) <= 5
    assert audit["total_used_tokens"] <= count_tokens(full) + 5
    assert audit["system_prompt_tokens"] < count_tokens(full) - memory_tokens // 2


def test_audit_without_memory_is_unchanged():
    full = assemble_system_prompt("You are a helpful assistant.", "small_talk", "", "")
    audit = context_manager.calculate_token_breakdown(full, "", [], "c1")
    assert audit["system_prompt_tokens"] == count_tokens(full)
    assert audit["memory_tokens"] == 0


def test_audit_survives_a_memory_text_that_is_not_in_the_prompt():
    audit = context_manager.calculate_token_breakdown("Just the persona.", "memory that is elsewhere", [], "c1")
    assert audit["system_prompt_tokens"] == count_tokens("Just the persona.")
    assert audit["memory_tokens"] > 0


def test_the_token_endpoint_counts_memory_once(client, user, conv, monkeypatch):
    from backend.app.routers import memory as memory_router
    monkeypatch.setattr(memory_router.memory_manager, "get_context", lambda **_k: MEMORY)
    r = client.get(f"/api/conversations/{conv['id']}/memory/tokens", headers=user["headers"])
    assert r.status_code == 200
    body = r.json()
    assert body["memory_tokens"] == count_tokens(MEMORY)
    assert body["system_prompt_tokens"] < count_tokens(MEMORY) // 2  # the persona alone: the long memory is not in this number


# ---- max_output_tokens reaches Gemini ----

def test_the_reply_cap_is_sent_to_gemini(monkeypatch):
    from backend.app.llm.client import LLMClient
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "k" * 24)
    monkeypatch.setattr(settings, "GROQ_API_KEY", "")
    monkeypatch.setattr(settings, "MAX_OUTPUT_TOKENS", 1234)
    c = LLMClient()
    assert c._primary_chat_llm.max_output_tokens == 1234
    assert c.get_primary_llm(0.3).max_output_tokens == 1234


def test_the_default_cap_leaves_room_for_thinking_tokens():
    # Gemini 2.5 counts its hidden thinking in this limit: a cap near the 1,000-token audit share would cut answers off
    assert settings.MAX_OUTPUT_TOKENS >= 4096
    assert settings.MAX_OUTPUT_TOKENS > settings.GENERATION_BUDGET
