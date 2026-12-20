"""Working out what kind of message this is must not hold the reply back."""
import asyncio
import time
from types import SimpleNamespace

import pytest

from backend.app.core.config import settings
from backend.app.llm.client import llm_client, quick_intent, rule_intent


class Helper:
    """A stand-in for the small helper model: answers `reply` after `delay` seconds and counts the calls."""
    def __init__(self, reply="analysis", delay=0.0):
        self.reply, self.delay, self.calls = reply, delay, 0

    def bind(self, **kw):
        return self

    async def ainvoke(self, messages):
        self.calls += 1
        await asyncio.sleep(self.delay)
        return SimpleNamespace(content=self.reply, usage_metadata=None)


def _classify(text):
    return asyncio.run(llm_client.classify_intent(text))


@pytest.mark.parametrize("text", ["hi", "Hello!", "hey there", "thanks a lot", "thank you so much", "ok", "okay cool", "bye",
                                  "good morning", "how are you?", "kaise ho bhai", "namaste", "नमस्ते", "haha ok", "got it, thanks"])
def test_plain_chit_chat_is_known_without_asking_a_model(text):
    assert quick_intent(text) == "small_talk"


@pytest.mark.parametrize("text", [
    "hi, what is my deadline?", "thanks, now write a function", "hello can you compare Postgres and MongoDB",
    "what is the capital of France", "ok so here is the plan for next week", "", "   ", "write a python function",
])
def test_anything_with_content_still_goes_to_the_model(text):
    assert quick_intent(text) is None


def test_chit_chat_never_calls_the_helper_model(monkeypatch):
    helper = Helper("analysis")
    monkeypatch.setattr(llm_client, "_utility_llm", helper)
    assert _classify("thanks!") == "small_talk"
    assert helper.calls == 0


def test_other_messages_use_the_helper_models_answer(monkeypatch):
    helper = Helper("'Analysis'")
    monkeypatch.setattr(llm_client, "_utility_llm", helper)
    assert _classify("Compare the two designs") == "analysis"
    assert helper.calls == 1


def test_a_slow_helper_costs_at_most_the_deadline_then_simple_rules_take_over(monkeypatch):
    monkeypatch.setattr(llm_client, "_utility_llm", Helper("small_talk", delay=5))
    monkeypatch.setattr(settings, "INTENT_TIMEOUT_SECONDS", 0.2)
    start = time.perf_counter()
    assert _classify("Why did we pick FastAPI?") == "analysis"  # the rules, not the (late) helper
    assert time.perf_counter() - start < 1.5


def test_a_helper_that_fails_or_talks_nonsense_falls_back_to_the_rules(monkeypatch):
    monkeypatch.setattr(llm_client, "_utility_llm", Helper("I am not sure what you mean"))
    assert _classify("who is the project manager?") == "factual_recall"

    class Broken(Helper):
        async def ainvoke(self, messages):
            raise RuntimeError("rate limited")
    monkeypatch.setattr(llm_client, "_utility_llm", Broken())
    assert _classify("deploy it to staging") == "instruction"


def test_without_a_helper_model_the_rules_answer(monkeypatch):
    monkeypatch.setattr(llm_client, "_utility_llm", None)
    assert _classify("Why is the sky blue") == "analysis"


@pytest.mark.parametrize("text,expected", [
    ("this whole thing is broken, fix it", "instruction"),   # 'this' is not 'hi', 'whole' is not 'who'
    ("which one should I pick", "instruction"),               # 'which' is not 'hi'
    ("who wrote the report", "factual_recall"),
    ("what is the deadline", "factual_recall"),
    ("remember my name is Asha", "factual_recall"),
    ("compare cats and dogs", "analysis"),
    ("Why?", "analysis"),
    ("hello, build me a table", "small_talk"),
    ("create a login form", "instruction"),
])
def test_the_simple_rules_match_whole_words_only(text, expected):
    assert rule_intent(text) == expected


def test_the_chat_still_streams_when_the_helper_is_slow(client, user, monkeypatch):
    """End to end: a stalled helper model delays the first token by the deadline, not by 25 seconds."""
    # Buffer memory: this test is about the wait before the reply. (Hybrid also asks the helper after the reply, which the slow helper would stretch.)
    conv = client.post("/api/conversations", headers=user["headers"], json={"memory_type": "buffer"}).json()
    monkeypatch.setattr(llm_client, "_utility_llm", Helper("analysis", delay=5))
    monkeypatch.setattr(settings, "INTENT_TIMEOUT_SECONDS", 0.2)

    async def fake(messages, temperature=0.7):
        yield "Sure."
    monkeypatch.setattr(llm_client, "astream_chat", fake)
    start = time.perf_counter()
    with client.stream("POST", f"/api/conversations/{conv['id']}/messages", headers=user["headers"], json={"content": "Explain the plan in depth"}) as r:
        body = "".join(r.iter_text())
    assert r.status_code == 200 and "Sure." in body
    assert time.perf_counter() - start < 2.5
