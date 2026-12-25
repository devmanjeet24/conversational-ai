"""OPT-IN test of the real PostgreSQL + pgvector side of the knowledge base (the `<=>` query, the HNSW index, owner isolation).

Skipped unless RUN_PG_TESTS=1, because it connects to the database named in backend/.env (your Neon). It writes only inside a
throw-away schema called rag_test_<random>, which it creates first and drops (CASCADE) at the end, so no real table or row is
touched. Run it with:   cd backend && RUN_PG_TESTS=1 ../.venv/bin/python -m pytest tests/test_rag_postgres.py -q
"""
import os
import uuid

import pytest

pytestmark = [pytest.mark.skipif(os.getenv("RUN_PG_TESTS") != "1", reason="opt-in: set RUN_PG_TESTS=1 (uses the database in backend/.env)"), pytest.mark.integration]


@pytest.fixture()
def pg():
    from dotenv import dotenv_values
    from sqlalchemy import create_engine, text
    from sqlalchemy.orm import sessionmaker

    from backend.app.core.database import Base
    from backend.app.models.db_models import Document, DocumentChunk

    url = dotenv_values(os.path.join(os.path.dirname(__file__), "..", ".env")).get("DATABASE_URL", "")
    if not url.startswith("postgres"):
        pytest.skip("backend/.env has no PostgreSQL DATABASE_URL")
    url = url.replace("postgresql://", "postgresql+psycopg2://", 1)
    schema = "rag_test_" + uuid.uuid4().hex[:10]
    admin = create_engine(url)
    with admin.begin() as c:
        c.execute(text(f'CREATE SCHEMA "{schema}"'))
    engine = create_engine(url, connect_args={"options": f"-c search_path={schema},public"})  # our tables first, the vector type from public
    try:
        with engine.begin() as c:
            c.execute(text("CREATE TABLE users (id VARCHAR(36) PRIMARY KEY)"))
        Base.metadata.create_all(engine, tables=[Document.__table__, DocumentChunk.__table__], checkfirst=False)
        with engine.begin() as c:
            c.execute(text("CREATE INDEX ix_test_hnsw ON document_chunks USING hnsw (embedding vector_cosine_ops)"))
        yield sessionmaker(bind=engine)
    finally:
        engine.dispose()
        with admin.begin() as c:
            c.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        admin.dispose()


def _add(Session, user_id, filename, pieces, status="ready"):
    from backend.app.models.db_models import Document, DocumentChunk
    from tests.rag_helpers import fake_embed
    db = Session()
    try:
        db.execute(__import__("sqlalchemy").text("INSERT INTO users (id) VALUES (:i) ON CONFLICT DO NOTHING"), {"i": user_id})
        d = Document(user_id=user_id, filename=filename, status=status, chunk_count=len(pieces))
        for i, t in enumerate(pieces):
            d.chunks.append(DocumentChunk(user_id=user_id, position=i, text=t, token_count=len(t.split()), embedding=fake_embed(t)))
        db.add(d)
        db.commit()
        return d.id
    finally:
        db.close()


def test_the_postgresql_query_ranks_like_the_python_one_and_keeps_people_apart(pg):
    from backend.app.core.retrieval import search_chunks
    from backend.app.core.vectors import cosine_similarity
    from tests.rag_helpers import fake_embed

    texts = ["Skills: Python, FastAPI, PostgreSQL, Docker", "Hobbies: cricket and chess", "Experience: built a chatbot with memory"]
    mine = _add(pg, "user-a", "resume.pdf", texts)
    _add(pg, "user-b", "secret.txt", ["Falcon budget is forty lakh"] + texts)  # also holds the same texts: must never show up for A
    _add(pg, "user-a", "busy.txt", ["python docker skills"], status="processing")

    q = fake_embed("python docker skills")
    db = pg()
    try:
        hits = search_chunks(db, "user-a", q, 3)
        assert [h.document_id for h in hits] == [mine] * len(hits) and hits[0].text == texts[0]
        assert [h.score for h in hits] == sorted((h.score for h in hits), reverse=True)
        for h in hits:
            assert h.score == pytest.approx(cosine_similarity(q, fake_embed(h.text)), abs=1e-5)  # the database and Python agree
        assert not any("Falcon" in h.text for h in search_chunks(db, "user-a", fake_embed("Falcon budget is forty lakh"), 10))
        assert search_chunks(db, "nobody", q, 5) == []
        assert len(search_chunks(db, "user-b", q, 2)) == 2
    finally:
        db.close()
