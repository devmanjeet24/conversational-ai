"""Lookup, last pieces: the same file twice, retry of a failed document, patience when rate-limited, and the re-index script."""
import asyncio

import pytest

from backend.app.core import knowledge
from backend.app.core.config import settings
from backend.app.core.database import SessionLocal
from backend.app.core.retrieval import search_chunks
from backend.app.llm import embeddings
from backend.app.llm.embeddings import Embedder, EmbeddingError, embedder, retry_wait
from backend.app.models.db_models import Document
from backend.scripts.reindex import reindex

from tests.rag_helpers import fake_embed
from tests.test_rag_documents import RESUME, chunks_of, docs, uid, upload


def _run(coro):
    return asyncio.run(coro)


def _hits(user, question="python fastapi"):
    db = SessionLocal()
    try:
        return search_chunks(db, uid(user), fake_embed(question))
    finally:
        db.close()


@pytest.fixture()
def flaky(monkeypatch):
    """An embedding service that works until .fail is set to a reason; .after = how many calls still work first."""
    class Flaky:
        fail = "rate_limit"
        after = 0
        sent = []
    f = Flaky()
    f.sent = []

    async def embed(texts):
        if f.fail and f.after <= 0:
            raise EmbeddingError(f.fail)
        f.after -= 1
        f.sent.append(list(texts))
        return [fake_embed(t) for t in texts]
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "fake-key-for-tests")
    monkeypatch.setattr(embedder, "embed_documents", embed)
    return f


# ---- the same file again
def test_the_same_file_is_refused_even_under_another_name(client, user, fake_embedder):
    assert upload(client, user, "resume.txt").status_code == 202
    r = upload(client, user, "copy.txt")
    assert r.status_code == 409 and 'already have this file as "resume.txt"' in r.json()["detail"]
    assert len(docs(client, user)) == 1 and len(fake_embedder["documents"]) == 1  # nothing was embedded (or paid) twice


def test_a_changed_file_with_the_same_name_is_a_new_document(client, user, fake_embedder):
    upload(client, user)
    assert upload(client, user, "resume.txt", RESUME + b" New line.").status_code == 202
    assert len(docs(client, user)) == 2


def test_someone_elses_copy_does_not_count_and_is_not_revealed(client, user, other_user, fake_embedder):
    assert upload(client, user).status_code == 202
    assert upload(client, other_user).status_code == 202


def test_a_deleted_file_can_be_uploaded_again(client, user, fake_embedder):
    first = upload(client, user).json()["id"]
    client.delete(f"/api/documents/{first}", headers=user["headers"])
    assert upload(client, user).status_code == 202


def test_uploading_a_failed_file_again_replaces_the_failed_one_even_at_the_limit(client, user, flaky, monkeypatch):
    monkeypatch.setattr(settings, "RAG_MAX_DOCUMENTS", 1)
    failed = upload(client, user).json()["id"]
    flaky.fail = None
    assert upload(client, user).status_code == 202
    [d] = docs(client, user)
    assert d["id"] != failed and d["status"] == "ready" and chunks_of(failed) == []


# ---- retry
def _retry(client, user, doc_id):
    return client.post(f"/api/documents/{doc_id}/retry", headers=user["headers"])


def test_a_failed_document_is_never_searched_and_retry_finishes_it(client, user, flaky):
    doc_id = upload(client, user).json()["id"]
    [d] = docs(client, user)
    assert d["status"] == "failed" and d["can_retry"] is True and _hits(user) == []
    flaky.fail = None
    r = _retry(client, user, doc_id)
    assert r.status_code == 202 and r.json()["status"] == "processing" and r.json()["can_retry"] is False
    [d] = docs(client, user)
    assert d["status"] == "ready" and d["error"] is None and d["can_retry"] is False
    assert len(_hits(user)) >= 1 and all(c.embedding for c in chunks_of(doc_id))


def test_retry_sends_only_the_missing_pieces_and_a_half_indexed_document_is_not_searched(client, user, flaky, monkeypatch):
    monkeypatch.setattr(settings, "EMBED_BATCH", 1)
    flaky.after = 1  # the first batch works, the second does not
    doc_id = upload(client, user, "long.txt", ("A sentence about python topic one. " * 300).encode()).json()["id"]
    pieces = chunks_of(doc_id)
    assert len(pieces) > 2 and [bool(c.embedding) for c in pieces] == [True] + [False] * (len(pieces) - 1)
    assert _hits(user) == []
    flaky.fail, flaky.sent = None, []
    assert _retry(client, user, doc_id).status_code == 202
    assert flaky.sent == [[c.text] for c in pieces[1:]]
    assert docs(client, user)[0]["status"] == "ready" and [c.id for c in chunks_of(doc_id)] == [c.id for c in pieces]


def test_a_retry_that_fails_again_can_be_retried_again(client, user, flaky):
    doc_id = upload(client, user).json()["id"]
    assert _retry(client, user, doc_id).status_code == 202
    [d] = docs(client, user)
    assert d["status"] == "failed" and d["can_retry"] is True


def test_what_cannot_be_retried_says_so(client, user, other_user, fake_embedder):
    ready = upload(client, user).json()["id"]
    assert _retry(client, user, ready).status_code == 409
    unreadable = upload(client, user, "lines.txt", b"-----\n=====\n" * 5).json()["id"]
    r = _retry(client, user, unreadable)
    assert r.status_code == 409 and "upload it again" in r.json()["detail"]
    assert _retry(client, user, "nope").status_code == 404
    assert client.post(f"/api/documents/{ready}/retry").status_code == 401


def test_nobody_else_can_retry_my_document(client, user, other_user, flaky):
    doc_id = upload(client, user).json()["id"]
    assert _retry(client, other_user, doc_id).status_code == 404
    assert docs(client, user)[0]["status"] == "failed"


def test_retry_respects_the_cap_on_documents_being_read(client, user, flaky, monkeypatch):
    doc_id = upload(client, user).json()["id"]
    monkeypatch.setattr(settings, "RAG_MAX_PROCESSING", 0)
    assert _retry(client, user, doc_id).status_code == 429


def test_after_a_restart_a_document_whose_text_was_saved_offers_retry(client, user, flaky):
    doc_id = upload(client, user).json()["id"]
    db = SessionLocal()
    try:
        db.get(Document, doc_id).status = "processing"  # the server stopped in the middle of the embedding
        db.commit()
    finally:
        db.close()
    knowledge.fail_interrupted()
    [d] = docs(client, user)
    assert d["status"] == "failed" and d["can_retry"] is True and d["error"] == knowledge.INTERRUPTED_RETRY


# ---- patience when the service says "too many requests"
def test_waits_grow_for_rate_limits_and_stay_short_for_the_rest(monkeypatch):
    monkeypatch.setattr(embeddings.random, "uniform", lambda a, b: 0)
    assert [retry_wait("rate_limit", n) for n in (1, 2, 3, 4)] == [5.0, 15.0, 30.0, None]
    assert [retry_wait("busy", n) for n in (1, 2)] == [1.5, None]
    assert [retry_wait("timeout", n) for n in (1, 2)] == [1.5, None]
    assert retry_wait("error", 1) is None and retry_wait("no_key", 1) is None


@pytest.mark.parametrize("failures,works", [(3, True), (4, False)])
def test_a_rate_limited_batch_gets_four_tries(monkeypatch, failures, works):
    calls, waits = [], []

    class Client:
        async def aembed_documents(self, batch, **_k):
            calls.append(1)
            if len(calls) <= failures:
                raise RuntimeError("429 RESOURCE_EXHAUSTED")
            return [fake_embed(t) for t in batch]

    async def pause(s):
        waits.append(s)
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "k")
    monkeypatch.setattr(embeddings, "_pause", pause)
    e = Embedder()
    monkeypatch.setattr(e, "_client", lambda: Client())
    if works:
        assert len(_run(e.embed_documents(["a"]))) == 1
    else:
        with pytest.raises(EmbeddingError) as ex:
            _run(e.embed_documents(["a"]))
        assert ex.value.reason == "rate_limit"
    assert len(calls) == 4 and len(waits) == 3 and waits == sorted(waits)


# ---- the re-index script
@pytest.fixture()
def new_model(monkeypatch):
    """The "new model": its vectors are the fake ones, reversed. Returns the texts it was asked for."""
    asked = []

    async def embed(texts):
        asked.extend(texts)
        return [fake_embed(t)[::-1] for t in texts]
    return lambda: (monkeypatch.setattr(embedder, "embed_documents", embed), asked)[1]


def test_reindex_shows_first_and_changes_only_with_apply(client, user, fake_embedder, new_model, capsys):
    doc_id = upload(client, user).json()["id"]
    before = [c.embedding for c in chunks_of(doc_id)]
    asked = new_model()
    assert _run(reindex(only=[doc_id])) == 0
    assert "Dry run" in capsys.readouterr().out and asked == [] and [c.embedding for c in chunks_of(doc_id)] == before
    assert _run(reindex(apply=True, only=[doc_id])) == 0
    after = chunks_of(doc_id)
    assert [c.embedding for c in after] != before and asked == [c.text for c in after]
    assert "Python" not in capsys.readouterr().out  # never prints what is in the documents


def test_reindex_keeps_the_old_vectors_of_a_document_that_fails(client, user, fake_embedder, monkeypatch):
    doc_id = upload(client, user).json()["id"]
    before = [c.embedding for c in chunks_of(doc_id)]

    async def boom(_t):
        raise EmbeddingError("rate_limit")
    monkeypatch.setattr(embedder, "embed_documents", boom)
    assert _run(reindex(apply=True, only=[doc_id])) == 1
    assert [c.embedding for c in chunks_of(doc_id)] == before


def test_reindex_empties_half_indexed_documents_so_two_models_never_mix(client, user, flaky, monkeypatch):
    monkeypatch.setattr(settings, "EMBED_BATCH", 1)
    flaky.after = 1
    doc_id = upload(client, user, "long.txt", ("A sentence about python topic one. " * 300).encode()).json()["id"]
    assert any(c.embedding for c in chunks_of(doc_id))
    assert _run(reindex(apply=True, only=[doc_id])) == 0
    assert not any(c.embedding for c in chunks_of(doc_id)) and docs(client, user)[0]["can_retry"] is True


def test_reindex_refuses_another_vector_size(client, user, fake_embedder, monkeypatch):
    doc_id = upload(client, user).json()["id"]
    monkeypatch.setattr(settings, "EMBED_DIM", 1536)
    assert _run(reindex(apply=True, only=[doc_id])) == 2


# ---- upgrading a database that already has documents
def test_an_old_documents_table_gets_the_hash_column_and_keeps_its_rows(monkeypatch, tmp_path):
    from sqlalchemy import create_engine, inspect, text
    from backend.app.core import database
    old = create_engine(f"sqlite:///{tmp_path}/old.db")
    with old.begin() as c:
        c.execute(text("CREATE TABLE documents (id VARCHAR(36) PRIMARY KEY, filename VARCHAR(255))"))
        c.execute(text("INSERT INTO documents VALUES ('d1', 'resume.pdf')"))
    monkeypatch.setattr(database, "engine", old)
    database._add_missing_columns()
    database._add_missing_columns()  # a second start changes nothing
    assert "content_hash" in {c["name"] for c in inspect(old).get_columns("documents")}
    with old.begin() as c:
        assert c.execute(text("SELECT id, filename, content_hash FROM documents")).all() == [("d1", "resume.pdf", None)]
