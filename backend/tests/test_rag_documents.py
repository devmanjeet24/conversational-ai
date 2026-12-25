"""Knowledge base, piece 4: upload, background indexing, status, delete, limits, account deletion.
(The embedding service is the offline fake. A TestClient finishes the background work before it returns, so the status read
right after an upload is the final one.)"""
import pytest

from backend.app.core import database
from backend.app.core import knowledge
from backend.app.core.config import settings
from backend.app.core.database import SessionLocal
from backend.app.llm.embeddings import REASON_TEXT, EmbeddingError, embedder
from backend.app.models.db_models import Document, DocumentChunk, User

from tests.test_attachments import PNG, blank_pdf, make_pdf

RESUME = (
    "Manjeet is a backend developer.\n\nSKILLS\nPython, FastAPI, PostgreSQL, Docker\nReact and Vite for the frontend.\n\n"
    "EXPERIENCE\nBuilt a chatbot with five memory strategies and a knowledge base. " * 3
).encode()


def upload(client, user, name="resume.txt", data=RESUME):
    return client.post("/api/documents", headers=user["headers"], files={"file": (name, data)})


def docs(client, user):
    return client.get("/api/documents", headers=user["headers"]).json()["documents"]


def chunks_of(doc_id):
    db = SessionLocal()
    try:
        return db.query(DocumentChunk).filter(DocumentChunk.document_id == doc_id).order_by(DocumentChunk.position).all()
    finally:
        db.close()


def uid(user):
    db = SessionLocal()
    try:
        return db.query(User).filter(User.email == user["email"]).one().id
    finally:
        db.close()


# ---- the happy path
def test_a_text_file_is_accepted_then_indexed_and_ready(client, user, fake_embedder):
    r = upload(client, user)
    assert r.status_code == 202
    body = r.json()
    assert body["status"] == "processing" and body["filename"] == "resume.txt" and body["chunk_count"] == 0
    [d] = docs(client, user)
    assert d["id"] == body["id"] and d["status"] == "ready" and d["error"] is None and d["chunk_count"] >= 1
    rows = chunks_of(d["id"])
    assert len(rows) == d["chunk_count"] and [c.position for c in rows] == list(range(len(rows)))
    assert all(c.user_id == uid(user) and c.embedding and len(c.embedding) == 768 and c.text for c in rows)
    assert sum(len(b) for b in fake_embedder["documents"]) == len(rows)  # every piece was embedded, and only once


def test_a_pdf_with_text_is_indexed(client, user, fake_embedder):
    assert upload(client, user, "plan.pdf", make_pdf("Falcon budget is forty lakh")).status_code == 202
    [d] = docs(client, user)
    assert d["status"] == "ready" and "Falcon budget" in chunks_of(d["id"])[0].text


def test_the_file_name_is_cleaned(client, user, fake_embedder):
    upload(client, user, "../../etc/passwd.txt")
    assert docs(client, user)[0]["filename"] == "passwd.txt"


def test_the_list_carries_the_limits_and_starts_empty(client, user):
    j = client.get("/api/documents", headers=user["headers"]).json()
    assert j["documents"] == [] and j["max_documents"] == 20 and j["max_file_mb"] == 10 and j["max_chunks"] == 500 and j["available"] is True


def test_login_is_required(client):
    assert client.get("/api/documents").status_code == 401
    assert client.post("/api/documents", files={"file": ("a.txt", b"hi")}).status_code == 401
    assert client.delete("/api/documents/x").status_code == 401


# ---- files that cannot be used: refused at once, nothing is stored
@pytest.mark.parametrize("name,data,code,word", [
    ("empty.txt", b"", 422, "empty"),
    ("pic.png", PNG, 422, "Images"),
    ("prog.bin", b"\x00\x01\x02\x03" * 100, 422, "not supported"),
    ("latin.txt", "caf\xe9 na\xefve".encode("latin-1") * 20, 422, "UTF-8"),
])
def test_unusable_files_are_refused_with_a_reason(client, user, fake_embedder, name, data, code, word):
    r = upload(client, user, name, data)
    assert r.status_code == code and word in r.json()["detail"]
    assert docs(client, user) == []


def test_a_file_over_the_size_limit_is_refused(client, user, fake_embedder, monkeypatch):
    monkeypatch.setattr(settings, "RAG_MAX_FILE_BYTES", 1024 * 1024)
    r = upload(client, user, "big.txt", b"word " * 300_000)
    assert r.status_code == 413 and "1 MB" in r.json()["detail"] and docs(client, user) == []


def test_without_a_gemini_key_the_upload_is_refused_up_front(client, user, monkeypatch):
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")
    r = upload(client, user)
    assert r.status_code == 503 and "No Gemini key" in r.json()["detail"] and docs(client, user) == []


def test_without_pgvector_the_knowledge_base_says_it_is_off_and_the_rest_still_works(client, user, fake_embedder, monkeypatch):
    monkeypatch.setattr(database, "vector_ready", False)
    j = client.get("/api/documents", headers=user["headers"]).json()
    assert j["available"] is False and j["documents"] == []
    assert upload(client, user).status_code == 503
    assert client.get("/api/conversations", headers=user["headers"]).status_code == 200


# ---- files that fail while being read: shown as failed, with one plain sentence
@pytest.mark.parametrize("name,data,word", [
    ("scan.pdf", None, "no selectable text"),
    ("broken.pdf", b"%PDF-1.4\nthis is not a pdf at all", "could not be read"),
])
def test_a_pdf_that_cannot_be_read_ends_as_failed_with_the_reason(client, user, fake_embedder, name, data, word):
    r = upload(client, user, name, blank_pdf() if data is None else data)
    assert r.status_code == 202
    [d] = docs(client, user)
    assert d["status"] == "failed" and word in d["error"] and d["chunk_count"] == 0 and chunks_of(d["id"]) == []
    assert fake_embedder["documents"] == []  # nothing was sent to the embedding service


def test_a_file_with_only_symbols_has_no_text_to_index(client, user, fake_embedder):
    upload(client, user, "lines.txt", b"-----\n=====\n*****\n" * 5)
    assert docs(client, user)[0]["error"] == knowledge.NO_TEXT


def test_a_document_with_too_many_pieces_fails_instead_of_being_half_indexed(client, user, fake_embedder, monkeypatch):
    monkeypatch.setattr(settings, "RAG_MAX_CHUNKS", 2)
    upload(client, user, "long.txt", ("A sentence about topic number one. " * 400).encode())
    [d] = docs(client, user)
    assert d["status"] == "failed" and d["error"] == knowledge.TOO_LONG and chunks_of(d["id"]) == []


def test_an_embedding_failure_marks_the_document_failed_and_keeps_only_the_text(client, user, monkeypatch):
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "fake-key-for-tests")

    async def boom(texts):
        raise EmbeddingError("rate_limit")
    monkeypatch.setattr(embedder, "embed_documents", boom)
    upload(client, user)
    [d] = docs(client, user)
    assert d["status"] == "failed" and d["error"] == REASON_TEXT["rate_limit"] and d["can_retry"] is True
    assert chunks_of(d["id"]) and all(c.embedding is None for c in chunks_of(d["id"]))  # kept for Retry; never searched (see test_rag_lookup_finish)


def test_any_other_crash_is_reported_plainly_and_never_leaks(client, user, monkeypatch, caplog):
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "fake-key-for-tests")

    async def boom(texts):
        raise RuntimeError("password=hunter2 AIzaSyFAKE resume text: Manjeet lives at 12 Secret Street")
    monkeypatch.setattr(embedder, "embed_documents", boom)
    with caplog.at_level("ERROR"):
        upload(client, user)
    [d] = docs(client, user)
    assert d["status"] == "failed" and d["error"] == knowledge.BROKEN
    assert "hunter2" not in caplog.text and "Secret Street" not in caplog.text and "RuntimeError" in caplog.text


# ---- limits
def test_at_most_20_documents_per_account(client, user, fake_embedder, monkeypatch):
    monkeypatch.setattr(settings, "RAG_MAX_DOCUMENTS", 2)
    for i in range(2):
        assert upload(client, user, f"d{i}.txt", RESUME + str(i).encode()).status_code == 202
    r = upload(client, user, "d3.txt")
    assert r.status_code == 409 and "2 documents" in r.json()["detail"] and len(docs(client, user)) == 2


def test_documents_still_being_read_are_capped(client, user, fake_embedder):
    db = SessionLocal()
    try:
        for i in range(3):
            db.add(Document(user_id=uid(user), filename=f"p{i}.txt", status="processing"))
        db.commit()
    finally:
        db.close()
    r = upload(client, user)
    assert r.status_code == 429 and "still being read" in r.json()["detail"]


# ---- ownership
def test_other_people_cannot_see_open_or_delete_my_documents(client, user, other_user, fake_embedder):
    mine = upload(client, user).json()["id"]
    assert docs(client, other_user) == []
    assert client.get(f"/api/documents/{mine}", headers=other_user["headers"]).status_code == 404
    assert client.delete(f"/api/documents/{mine}", headers=other_user["headers"]).status_code == 404
    assert len(chunks_of(mine)) > 0 and docs(client, user)[0]["id"] == mine  # untouched
    assert client.get(f"/api/documents/{mine}", headers=user["headers"]).json()["status"] == "ready"


# ---- delete
def test_deleting_a_document_removes_it_and_only_its_chunks(client, user, fake_embedder):
    a = upload(client, user, "a.txt").json()["id"]
    b = upload(client, user, "b.txt", b"Completely different words about gardening and tomatoes. " * 5).json()["id"]
    assert client.delete(f"/api/documents/{a}", headers=user["headers"]).status_code == 200
    assert [d["id"] for d in docs(client, user)] == [b]
    assert chunks_of(a) == [] and len(chunks_of(b)) > 0
    assert client.delete(f"/api/documents/{a}", headers=user["headers"]).status_code == 404  # already gone


def test_a_document_deleted_while_it_is_being_indexed_leaves_nothing_behind(client, user, fake_embedder):
    import asyncio
    db = SessionLocal()
    try:
        d = Document(user_id=uid(user), filename="gone.txt", status="processing")
        db.add(d)
        db.commit()
        doc_id = d.id
        db.delete(d)  # the person pressed Delete while the indexer was working
        db.commit()
    finally:
        db.close()
    asyncio.run(knowledge.ingest_document(doc_id, uid(user), "gone.txt", RESUME))
    assert chunks_of(doc_id) == []


# ---- account deletion
def test_deleting_the_account_removes_documents_and_chunks_but_not_other_peoples(client, user, other_user, fake_embedder):
    mine, theirs = upload(client, user).json()["id"], upload(client, other_user).json()["id"]
    assert len(chunks_of(mine)) > 0
    assert client.delete("/api/auth/me?confirm=DELETE", headers=user["headers"]).status_code == 200
    db = SessionLocal()
    try:
        assert db.query(Document).filter(Document.id == mine).count() == 0
        assert db.query(DocumentChunk).filter(DocumentChunk.document_id == mine).count() == 0
        assert db.query(Document).filter(Document.id == theirs).count() == 1
        assert db.query(DocumentChunk).filter(DocumentChunk.document_id == theirs).count() > 0
    finally:
        db.close()


# ---- restart
def test_documents_left_processing_by_a_stopped_server_are_marked_failed_at_startup(client, user, fake_embedder):
    db = SessionLocal()
    try:
        db.add(Document(user_id=uid(user), filename="half.txt", status="processing"))
        db.add(Document(user_id=uid(user), filename="done.txt", status="ready", chunk_count=3))
        db.commit()
    finally:
        db.close()
    assert knowledge.fail_interrupted() >= 1
    by_name = {d["filename"]: d for d in docs(client, user)}
    assert by_name["half.txt"]["status"] == "failed" and by_name["half.txt"]["error"] == knowledge.INTERRUPTED
    assert by_name["done.txt"]["status"] == "ready"
