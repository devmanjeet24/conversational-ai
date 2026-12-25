"""Knowledge base, piece 1: the vector column, the two tables and the fake embedder. (Runs on SQLite; the PostgreSQL side is
checked by rendering the SQL it would send, and for real by the opt-in test in test_rag_postgres.py.)"""
import math

import pytest
from sqlalchemy.dialects import postgresql
from sqlalchemy.exc import IntegrityError
from sqlalchemy.schema import CreateTable

from backend.app.core import database
from backend.app.core.config import settings
from backend.app.core.database import SessionLocal
from backend.app.core.vectors import Vector, check_vector, cosine_similarity, to_literal
from backend.app.models.db_models import Document, DocumentChunk, User

from tests.rag_helpers import fake_embed

DIM = settings.EMBED_DIM


def _user_id(user):
    db = SessionLocal()
    try:
        return db.query(User).filter(User.email == user["email"]).one().id
    finally:
        db.close()


# ---- the fake embedder
def test_the_fake_embedder_is_predictable_and_has_the_configured_size():
    a = fake_embed("my dog is called Tommy")
    assert len(a) == DIM == 768
    assert a == fake_embed("my dog is called Tommy")
    assert math.isclose(math.sqrt(sum(x * x for x in a)), 1.0, rel_tol=1e-9)
    assert fake_embed("") == [0.0] * DIM  # nothing to count: a zero vector, never a crash


def test_texts_that_share_words_are_closer_than_unrelated_ones():
    q = fake_embed("what are my python skills")
    close = cosine_similarity(q, fake_embed("skills python django fastapi"))
    far = cosine_similarity(q, fake_embed("banana smoothie recipe with honey"))
    assert close > 0.3 and far == 0.0 and close > far


def test_cosine_similarity_basics():
    assert math.isclose(cosine_similarity([1, 0], [1, 0]), 1.0)
    assert math.isclose(cosine_similarity([1, 0], [0, 1]), 0.0, abs_tol=1e-12)
    assert math.isclose(cosine_similarity([1, 0], [-1, 0]), -1.0)
    assert cosine_similarity([0, 0], [1, 1]) == 0.0  # a zero vector is "unrelated", not a division by zero


# ---- the vector column type
def test_a_vector_survives_a_round_trip(client, user):
    uid, vec = _user_id(user), fake_embed("hello world")
    db = SessionLocal()
    try:
        doc = Document(user_id=uid, filename="a.txt")
        doc.chunks.append(DocumentChunk(user_id=uid, position=0, text="hello world", token_count=2, embedding=vec))
        db.add(doc)
        db.commit()
        got = db.query(DocumentChunk).filter(DocumentChunk.document_id == doc.id).one()
        assert got.embedding == pytest.approx(vec)
        assert isinstance(got.embedding, list) and len(got.embedding) == DIM
    finally:
        db.close()


def test_a_chunk_may_wait_for_its_embedding(client, user):
    uid = _user_id(user)
    db = SessionLocal()
    try:
        doc = Document(user_id=uid, filename="b.txt")
        doc.chunks.append(DocumentChunk(user_id=uid, position=0, text="not embedded yet"))
        db.add(doc)
        db.commit()
        assert db.query(DocumentChunk).filter(DocumentChunk.document_id == doc.id).one().embedding is None
    finally:
        db.close()


@pytest.mark.parametrize("bad", [[0.1] * (DIM - 1), [0.1] * (DIM + 1), [float("nan")] * DIM, [float("inf")] * DIM, ["x"] * DIM])
def test_a_wrong_sized_or_broken_vector_is_refused_before_it_is_stored(bad):
    with pytest.raises((ValueError, TypeError)):
        check_vector(bad, DIM)
    with pytest.raises((ValueError, TypeError)):
        Vector(DIM).process_bind_param(bad, database.engine.dialect)


def test_on_postgresql_the_column_is_a_pgvector_column_and_values_use_its_text_form():
    sql = str(CreateTable(DocumentChunk.__table__).compile(dialect=postgresql.dialect()))
    assert "embedding vector(768)" in sql
    assert "user_id VARCHAR(36) NOT NULL" in sql and "ON DELETE CASCADE" in sql
    assert Vector(3).process_bind_param([1, 2.5, 0], postgresql.dialect()) == "[1.0,2.5,0.0]"
    assert to_literal([0.25, -1]) == "[0.25,-1.0]"
    assert Vector(3).process_result_value("[1,2.5,0]", postgresql.dialect()) == [1.0, 2.5, 0.0]  # what psycopg2 hands back


# ---- the tables
def test_a_new_document_starts_as_processing_with_no_chunks(client, user):
    uid = _user_id(user)
    db = SessionLocal()
    try:
        doc = Document(user_id=uid, filename="resume.pdf", mime="application/pdf", size_bytes=1234)
        db.add(doc)
        db.commit()
        db.refresh(doc)
        assert (doc.status, doc.chunk_count, doc.error) == ("processing", 0, None)
        assert doc.created_at is not None and len(doc.id) == 36
    finally:
        db.close()


def test_deleting_a_document_deletes_its_chunks_and_only_its_own(client, user):
    uid = _user_id(user)
    db = SessionLocal()
    try:
        keep, drop = Document(user_id=uid, filename="keep.txt"), Document(user_id=uid, filename="drop.txt")
        for d, n in ((keep, 2), (drop, 3)):
            for i in range(n):
                d.chunks.append(DocumentChunk(user_id=uid, position=i, text=f"{d.filename} {i}", embedding=fake_embed(d.filename)))
            db.add(d)
        db.commit()
        keep_id, drop_id = keep.id, drop.id
        db.delete(db.get(Document, drop_id))
        db.commit()
        assert db.query(DocumentChunk).filter(DocumentChunk.document_id == drop_id).count() == 0
        assert db.query(DocumentChunk).filter(DocumentChunk.document_id == keep_id).count() == 2
    finally:
        db.close()


def test_every_chunk_must_have_an_owner(client, user):
    uid = _user_id(user)
    db = SessionLocal()
    try:
        doc = Document(user_id=uid, filename="c.txt")
        db.add(doc)
        db.commit()
        db.add(DocumentChunk(document_id=doc.id, user_id=None, position=0, text="orphan"))
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()
    finally:
        db.close()


# ---- startup
def test_on_sqlite_the_knowledge_base_is_ready_without_any_extension():
    assert database._check_vector_support() is True and database.vector_ready is True


class _Broken:
    """A PostgreSQL engine whose every connection fails, with a secret in the error text."""
    class dialect: name = "postgresql"

    def connect(self):
        raise RuntimeError("secret-connection-string://user:hunter2@host")


def test_if_the_vector_column_cannot_be_checked_only_the_knowledge_base_is_off_and_the_log_has_no_error_text(monkeypatch, caplog):
    monkeypatch.setattr(database, "vector_ready", True)
    monkeypatch.setattr(database, "engine", _Broken())
    with caplog.at_level("ERROR"):
        assert database._check_vector_support() is False
    assert database.vector_ready is False
    assert "hunter2" not in caplog.text and "RuntimeError" in caplog.text


def test_vectors_of_another_size_switch_the_knowledge_base_off(monkeypatch, caplog):
    class _Conn:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def execute(self, *a): return self
        def scalar(self): return 1536

    class _Engine(_Broken):
        def connect(self): return _Conn()

    monkeypatch.setattr(database, "vector_ready", True)
    monkeypatch.setattr(database, "engine", _Engine())
    assert database._check_vector_support() is False and database.vector_ready is False
    assert "1536" in caplog.text
