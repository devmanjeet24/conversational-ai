"""Knowledge base, piece 3: the embedding client (Gemini calls are replaced by fakes: no key, no network, no cost)."""
import asyncio

import pytest

from backend.app.core.config import settings
from backend.app.core.database import SessionLocal
from backend.app.core.usage import cost_usd, set_usage_context
from backend.app.llm.embeddings import REASON_TEXT, EmbeddingError, Embedder, reason_of
from backend.app.models.db_models import UsageEvent, User

from tests.rag_helpers import fake_embed

DIM = settings.EMBED_DIM


def _run(coro):
    return asyncio.run(coro)


class FakeClient:
    """Stands in for LangChain's GoogleGenerativeAIEmbeddings."""

    def __init__(self, fail=None, vectors=None, delay=0.0):
        self.fail, self.vectors, self.delay = fail, vectors, delay
        self.doc_calls, self.query_calls = [], []

    async def aembed_documents(self, texts, **kw):
        self.doc_calls.append((list(texts), kw))
        if self.delay:
            await asyncio.sleep(self.delay)
        if self.fail:
            f = self.fail.pop(0) if isinstance(self.fail, list) else self.fail
            if f:
                raise f
        return self.vectors if self.vectors is not None else [fake_embed(t) for t in texts]

    async def aembed_query(self, text, **kw):
        self.query_calls.append((text, kw))
        if self.delay:
            await asyncio.sleep(self.delay)
        if self.fail:
            raise self.fail[0] if isinstance(self.fail, list) else self.fail
        return self.vectors[0] if self.vectors is not None else fake_embed(text)


@pytest.fixture()
def emb(monkeypatch):
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "fake-key-for-tests")
    monkeypatch.setattr("backend.app.llm.embeddings._pause", _no_sleep)  # the retry pause is not worth waiting for
    e = Embedder()

    def use(client):
        monkeypatch.setattr(e, "_client", lambda: client)
        return client
    e.use = use
    return e


async def _no_sleep(_s):
    return None


# ---- documents
def test_every_text_gets_one_vector_in_order(emb):
    c = emb.use(FakeClient())
    out = _run(emb.embed_documents(["alpha beta", "gamma delta", "alpha beta"]))
    assert len(out) == 3 and all(len(v) == DIM for v in out)
    assert out[0] == out[2] and out[0] != out[1]
    kw = c.doc_calls[0][1]
    assert kw["task_type"] == "RETRIEVAL_DOCUMENT" and kw["output_dimensionality"] == 768


def test_many_texts_go_out_in_batches(emb, monkeypatch):
    monkeypatch.setattr(settings, "EMBED_BATCH", 50)
    c = emb.use(FakeClient())
    texts = [f"piece {i}" for i in range(120)]
    out = _run(emb.embed_documents(texts))
    assert [len(call[0]) for call in c.doc_calls] == [50, 50, 20]
    assert out == [fake_embed(t) for t in texts]  # the order survives batching


def test_nothing_to_embed_makes_no_call(emb):
    c = emb.use(FakeClient())
    assert _run(emb.embed_documents([])) == [] and c.doc_calls == []


# ---- failures: fixed reasons, never provider text
def test_without_a_key_it_fails_with_no_key_and_calls_nothing(monkeypatch):
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")
    e = Embedder()
    with pytest.raises(EmbeddingError) as ex:
        _run(e.embed_documents(["x"]))
    assert ex.value.reason == "no_key" and "Gemini key" in ex.value.text
    with pytest.raises(EmbeddingError) as ex:
        _run(e.embed_query("x"))
    assert ex.value.reason == "no_key"


@pytest.mark.parametrize("err,reason", [
    (RuntimeError("429 RESOURCE_EXHAUSTED quota exceeded"), "rate_limit"),
    (RuntimeError("503 UNAVAILABLE The model is overloaded"), "busy"),
    (asyncio.TimeoutError(), "timeout"),
    (RuntimeError("deadline exceeded"), "timeout"),
    (RuntimeError("API key not valid"), "error"),
    (ValueError("anything else"), "error"),
])
def test_errors_become_fixed_reason_codes(err, reason):
    assert reason_of(err) == reason


def test_a_provider_error_never_reaches_the_error_or_the_log(emb, caplog):
    secret = RuntimeError("AIzaSyFAKE-secret-key https://internal.example/v1 user@example.com")
    emb.use(FakeClient(fail=secret))
    with caplog.at_level("WARNING"):
        with pytest.raises(EmbeddingError) as ex:
            _run(emb.embed_documents(["x"]))
    assert ex.value.reason == "error"
    shown = str(ex.value) + ex.value.text + caplog.text
    assert "AIza" not in shown and "internal.example" not in shown and "example.com" not in shown


def test_a_busy_service_is_tried_once_more_then_works(emb):
    c = emb.use(FakeClient(fail=[RuntimeError("503 UNAVAILABLE"), None]))
    out = _run(emb.embed_documents(["hello world"]))
    assert len(out) == 1 and len(c.doc_calls) == 2


def test_a_busy_service_that_stays_busy_fails_after_two_tries(emb):
    c = emb.use(FakeClient(fail=RuntimeError("503 UNAVAILABLE")))
    with pytest.raises(EmbeddingError) as ex:
        _run(emb.embed_documents(["hello"]))
    assert ex.value.reason == "busy" and len(c.doc_calls) == 2


def test_a_plain_error_is_not_retried(emb):
    c = emb.use(FakeClient(fail=RuntimeError("API key not valid")))
    with pytest.raises(EmbeddingError):
        _run(emb.embed_documents(["hello"]))
    assert len(c.doc_calls) == 1


def test_a_slow_batch_times_out(emb, monkeypatch):
    monkeypatch.setattr(settings, "EMBED_BATCH_TIMEOUT", 0.05)
    c = emb.use(FakeClient(delay=1.0))
    with pytest.raises(EmbeddingError) as ex:
        _run(emb.embed_documents(["hello"]))
    assert ex.value.reason == "timeout" and len(c.doc_calls) == 2  # timeouts count as temporary: one more try


def test_one_failed_batch_fails_the_whole_call_so_a_half_document_is_never_stored(emb, monkeypatch):
    monkeypatch.setattr(settings, "EMBED_BATCH", 2)
    emb.use(FakeClient(fail=[None, RuntimeError("API key not valid")]))
    with pytest.raises(EmbeddingError):
        _run(emb.embed_documents(["a", "b", "c", "d"]))


@pytest.mark.parametrize("bad", [
    [[0.1] * (DIM - 1)],                 # wrong size
    [[float("nan")] * DIM],              # not a number
    [[0.1] * DIM, [0.1] * DIM],          # more vectors than texts
    [],                                  # fewer
    "garbage",
])
def test_a_wrong_answer_from_the_service_is_an_error_not_something_stored(emb, bad):
    emb.use(FakeClient(vectors=bad))
    with pytest.raises(EmbeddingError) as ex:
        _run(emb.embed_documents(["only one text"]))
    assert ex.value.reason == "error"


# ---- the question
def test_a_question_gets_one_vector_with_the_query_task_type(emb):
    c = emb.use(FakeClient())
    v = _run(emb.embed_query("  what are my skills?  "))
    assert len(v) == DIM
    text, kw = c.query_calls[0]
    assert text == "what are my skills?" and kw["task_type"] == "RETRIEVAL_QUERY" and kw["output_dimensionality"] == 768


def test_an_empty_question_is_refused_without_a_call(emb):
    c = emb.use(FakeClient())
    with pytest.raises(EmbeddingError):
        _run(emb.embed_query("   "))
    assert c.query_calls == []


def test_a_slow_question_gives_up_quickly_and_is_not_retried(emb, monkeypatch):
    monkeypatch.setattr(settings, "EMBED_QUERY_TIMEOUT", 0.05)
    c = emb.use(FakeClient(delay=1.0))
    with pytest.raises(EmbeddingError) as ex:
        _run(emb.embed_query("hello"))
    assert ex.value.reason == "timeout" and len(c.query_calls) == 1


def test_a_failing_question_embedding_raises_a_fixed_reason(emb):
    emb.use(FakeClient(fail=RuntimeError("429 quota")))
    with pytest.raises(EmbeddingError) as ex:
        _run(emb.embed_query("hello"))
    assert ex.value.reason == "rate_limit" and ex.value.text == REASON_TEXT["rate_limit"]


# ---- usage
def _uid(user):
    db = SessionLocal()
    try:
        return db.query(User).filter(User.email == user["email"]).one().id
    finally:
        db.close()


def _events(uid, kind="embed"):
    db = SessionLocal()
    try:
        return db.query(UsageEvent).filter(UsageEvent.user_id == uid, UsageEvent.kind == kind).all()
    finally:
        db.close()


def test_embedding_calls_are_written_down_as_usage_kind_embed(client, user, emb, monkeypatch):
    monkeypatch.setattr(settings, "EMBED_BATCH", 2)
    uid = _uid(user)
    emb.use(FakeClient())
    set_usage_context(uid, None)
    _run(emb.embed_documents(["one two three", "four five", "six seven eight nine"]))  # 2 batches
    _run(emb.embed_query("what is six"))
    rows = _events(uid)
    assert len(rows) == 3
    assert all(r.provider == "gemini-embedding" and r.model == settings.EMBED_MODEL and r.output_tokens == 0 and r.estimated for r in rows)
    assert all(r.input_tokens > 0 for r in rows)


def test_a_failed_call_is_not_billed_and_embeddings_never_count_as_chat_messages(client, user, emb):
    uid = _uid(user)
    emb.use(FakeClient(fail=RuntimeError("API key not valid")))
    set_usage_context(uid, None)
    with pytest.raises(EmbeddingError):
        _run(emb.embed_documents(["x y z"]))
    assert _events(uid) == [] and _events(uid, "message") == []


def test_embedding_cost_uses_the_embedding_price_not_the_chat_price(monkeypatch):
    monkeypatch.setattr(settings, "EMBED_PRICE_INPUT", 0.2)
    assert cost_usd("gemini-embedding", 1_000_000, 0) == pytest.approx(0.2)
    assert cost_usd("gemini-embedding", 1_000_000, 500) == pytest.approx(0.2)  # no output price for embeddings
    assert cost_usd("gemini", 1_000_000, 0) != pytest.approx(0.2)


def test_the_usage_report_still_works_with_embedding_rows(client, user, emb):
    uid = _uid(user)
    emb.use(FakeClient())
    set_usage_context(uid, None)
    _run(emb.embed_documents(["some text to embed"]))
    r = client.get("/api/usage", headers=user["headers"])
    assert r.status_code == 200 and r.json()["month"]["input_tokens"] > 0 and r.json()["month"]["messages"] == 0


# ---- the shared test fake
def test_the_fake_embedder_fixture_replaces_both_calls_and_counts_them(fake_embedder):
    from backend.app.llm.embeddings import embedder
    out = _run(embedder.embed_documents(["a b", "c d"]))
    q = _run(embedder.embed_query("a b"))
    assert out[0] == q and fake_embedder["documents"] == [["a b", "c d"]] and fake_embedder["query"] == ["a b"]
