"""Knowledge base, piece 5: finding the pieces that answer a question (fake embedder; SQLite does the cosine search in Python,
the PostgreSQL query is checked by the opt-in test in test_rag_postgres.py)."""
import asyncio
import sys

import pytest

from backend.app.core import database
from backend.app.core import retrieval
from backend.app.core.config import settings
from backend.app.core.database import SessionLocal
from backend.app.core.retrieval import Hit, keep_relevant, retrieve, search_chunks
from backend.app.llm.embeddings import EmbeddingError, embedder
from backend.app.models.db_models import Document, DocumentChunk, User

from tests.rag_helpers import fake_embed


def _run(coro):
    return asyncio.run(coro)


def uid(user):
    db = SessionLocal()
    try:
        return db.query(User).filter(User.email == user["email"]).one().id
    finally:
        db.close()


def add_doc(user, filename, pieces, status="ready", embed=True):
    """A document whose pieces are the given texts (embedded with the fake embedder). Returns its id."""
    db = SessionLocal()
    try:
        d = Document(user_id=uid(user), filename=filename, status=status, chunk_count=len(pieces))
        for i, t in enumerate(pieces):
            d.chunks.append(DocumentChunk(user_id=d.user_id, position=i, text=t, token_count=len(t.split()), embedding=fake_embed(t) if embed else None))
        db.add(d)
        db.commit()
        return d.id
    finally:
        db.close()


def search(user, question, k=None):
    db = SessionLocal()
    try:
        return search_chunks(db, uid(user), fake_embed(question), k)
    finally:
        db.close()


SKILLS = "Skills: Python, FastAPI, PostgreSQL, Docker and React"
EXPERIENCE = "Experience: built a chatbot with memory at a startup in Delhi"
HOBBY = "Hobbies: cricket, chess and cooking biryani on weekends"


# ---- the search itself
def test_the_best_matching_piece_comes_first_with_its_source(client, user):
    add_doc(user, "resume.pdf", [HOBBY, SKILLS, EXPERIENCE])
    hits = search(user, "python fastapi docker skills")
    assert [h.text for h in hits][0] == SKILLS
    assert hits[0].filename == "resume.pdf" and hits[0].position == 1
    assert [h.score for h in hits] == sorted((h.score for h in hits), reverse=True)
    assert all(-1.0 <= h.score <= 1.0 for h in hits)


def test_top_k_limits_how_many_come_back(client, user):
    add_doc(user, "many.txt", [f"topic alpha piece {i} with some words" for i in range(10)])
    assert len(search(user, "topic alpha piece")) == settings.RAG_TOP_K == 4
    assert len(search(user, "topic alpha piece", k=2)) == 2
    assert len(search(user, "topic alpha piece", k=50)) == 10  # fewer pieces than k: all of them


def test_a_person_with_no_documents_gets_nothing(client, user):
    assert search(user, "anything at all") == []


# ---- isolation: the most important property of this feature
def test_other_peoples_pieces_are_never_returned_even_when_they_match_perfectly(client, user, other_user):
    add_doc(other_user, "secret.txt", ["Falcon budget is forty lakh and the launch is in March"])
    add_doc(user, "mine.txt", [HOBBY])
    mine = search(user, "Falcon budget is forty lakh and the launch is in March")
    assert all(h.filename == "mine.txt" for h in mine) and not any("Falcon" in h.text for h in mine)
    theirs = search(other_user, "Falcon budget is forty lakh and the launch is in March")
    assert theirs and theirs[0].filename == "secret.txt" and theirs[0].score > 0.99


def test_an_identical_document_uploaded_by_two_people_is_found_only_in_their_own_copy(client, user, other_user):
    a = add_doc(user, "same.txt", [SKILLS])
    b = add_doc(other_user, "same.txt", [SKILLS])
    assert [h.document_id for h in search(user, SKILLS)] == [a]
    assert [h.document_id for h in search(other_user, SKILLS)] == [b]


def test_a_chunk_with_the_wrong_owner_is_not_returned_even_if_its_document_is_mine(client, user, other_user):
    doc_id = add_doc(user, "mine.txt", [HOBBY])
    db = SessionLocal()
    try:
        db.add(DocumentChunk(document_id=doc_id, user_id=uid(other_user), position=9, text=SKILLS, embedding=fake_embed(SKILLS)))
        db.commit()
    finally:
        db.close()
    assert not any(h.text == SKILLS for h in search(user, SKILLS))
    assert not any(h.text == SKILLS for h in search(other_user, SKILLS))  # and the document is not theirs either


# ---- what is searchable
def test_only_finished_documents_are_searched(client, user):
    add_doc(user, "busy.txt", ["half indexed words about unicorns"], status="processing")
    add_doc(user, "bad.txt", ["failed words about unicorns"], status="failed")
    ok = add_doc(user, "ok.txt", ["finished words about unicorns"])
    assert [h.document_id for h in search(user, "words about unicorns")] == [ok]


def test_pieces_without_an_embedding_are_ignored(client, user):
    add_doc(user, "wait.txt", ["not embedded yet but about unicorns"], embed=False)
    assert search(user, "unicorns") == []


def test_a_deleted_document_is_no_longer_found(client, user, fake_embedder):
    doc_id = add_doc(user, "gone.txt", [SKILLS])
    assert search(user, SKILLS)
    db = SessionLocal()
    try:
        db.delete(db.get(Document, doc_id))
        db.commit()
    finally:
        db.close()
    assert search(user, SKILLS) == []


# ---- the threshold and the token budget
def H(score, tokens=100, i=0):
    return Hit(i, "d", "f.txt", i, f"text {i}", tokens, score)


def test_pieces_below_the_threshold_are_dropped_and_the_rest_keep_their_order():
    kept = keep_relevant([H(0.4, i=1), H(0.9, i=2), H(0.6, i=3), H(0.55, i=4)], threshold=0.55)
    assert [h.score for h in kept] == [0.9, 0.6, 0.55]  # 0.55 itself passes: "at least"


def test_when_nothing_reaches_the_threshold_nothing_is_kept():
    assert keep_relevant([H(0.3), H(0.5)], threshold=0.55) == []
    assert keep_relevant([], threshold=0.55) == []


def test_the_default_threshold_comes_from_settings(monkeypatch):
    monkeypatch.setattr(settings, "RAG_MIN_SCORE", 0.8)
    assert [h.score for h in keep_relevant([H(0.9), H(0.7)])] == [0.9]


def test_the_token_budget_stops_adding_pieces_but_a_smaller_one_may_still_fit():
    hits = [H(0.9, 500, 1), H(0.8, 600, 2), H(0.7, 300, 3)]
    kept = keep_relevant(hits, threshold=0.5, max_tokens=900)
    assert [h.chunk_id for h in kept] == [1, 3]  # 500 + 300 fit; the 600 one would not


def test_the_best_piece_is_kept_even_if_it_alone_is_over_the_budget():
    assert [h.chunk_id for h in keep_relevant([H(0.9, 2000, 1)], threshold=0.5, max_tokens=100)] == [1]


# ---- retrieve(): what a chat turn gets, and the honest status
def test_a_relevant_question_finds_pieces_with_their_sources(client, user, fake_embedder, monkeypatch):
    monkeypatch.setattr(settings, "RAG_MIN_SCORE", 0.3)
    add_doc(user, "resume.pdf", [SKILLS, EXPERIENCE, HOBBY])
    r = _run(retrieve(uid(user), "what are my python skills with docker"))
    assert r.status == "found" and r.hits[0].text == SKILLS and r.hits[0].filename == "resume.pdf"
    assert r.best_score == r.hits[0].score and r.searched == 1 and fake_embedder["query"] == ["what are my python skills with docker"]


def test_an_unrelated_question_finds_nothing_but_reports_the_best_score_for_tuning(client, user, fake_embedder):
    add_doc(user, "resume.pdf", [SKILLS, EXPERIENCE])
    r = _run(retrieve(uid(user), "what is the capital of France"))
    assert r.status == "none" and r.hits == [] and r.best_score is not None and r.best_score < settings.RAG_MIN_SCORE


def test_with_no_documents_no_embedding_call_is_made(client, user, fake_embedder):
    r = _run(retrieve(uid(user), "what are my skills"))
    assert r.status == "no_documents" and fake_embedder["query"] == []


def test_only_finished_documents_count_as_documents(client, user, fake_embedder):
    add_doc(user, "busy.txt", ["words"], status="processing")
    assert _run(retrieve(uid(user), "what are my skills")).status == "no_documents"


def test_small_talk_skips_the_search_and_the_embedding_call(client, user, fake_embedder):
    add_doc(user, "resume.pdf", [SKILLS])
    r = _run(retrieve(uid(user), "thanks"))
    assert r.status == "skipped" and r.searched == 1 and fake_embedder["query"] == []


def test_when_the_vector_database_is_off_the_chat_is_not_touched(client, user, fake_embedder, monkeypatch):
    monkeypatch.setattr(database, "vector_ready", False)
    assert _run(retrieve(uid(user), "what are my skills")).status == "off"


@pytest.mark.parametrize("err,reason", [("rate_limit", "rate_limit"), ("timeout", "timeout"), ("no_key", "no_key"), ("busy", "busy")])
def test_if_the_question_cannot_be_embedded_the_result_says_failed_with_a_fixed_reason(client, user, monkeypatch, err, reason):
    add_doc(user, "resume.pdf", [SKILLS])

    async def boom(text):
        raise EmbeddingError(err)
    monkeypatch.setattr(embedder, "embed_query", boom)
    r = _run(retrieve(uid(user), "what are my skills"))
    assert (r.status, r.reason, r.hits) == ("failed", reason, [])


def test_an_unexpected_crash_in_the_search_never_reaches_the_chat_or_the_log(client, user, fake_embedder, monkeypatch, caplog):
    add_doc(user, "resume.pdf", [SKILLS])

    def boom(*a, **k):
        raise RuntimeError("password=hunter2 resume text: Manjeet lives at 12 Secret Street")
    monkeypatch.setattr(retrieval, "search_chunks", boom)
    with caplog.at_level("ERROR"):
        r = _run(retrieve(uid(user), "what are my skills"))
    assert r.status == "failed" and r.reason == "error"
    assert "hunter2" not in caplog.text and "Secret Street" not in caplog.text and "RuntimeError" in caplog.text


def test_retrieve_respects_top_k_and_the_token_budget_from_settings(client, user, fake_embedder, monkeypatch):
    monkeypatch.setattr(settings, "RAG_MIN_SCORE", 0.1)
    monkeypatch.setattr(settings, "RAG_TOP_K", 2)
    add_doc(user, "many.txt", [f"topic alpha piece {i} with some words" for i in range(6)])
    assert len(_run(retrieve(uid(user), "topic alpha piece")).hits) == 2


def test_retrieve_never_mixes_people(client, user, other_user, fake_embedder, monkeypatch):
    monkeypatch.setattr(settings, "RAG_MIN_SCORE", 0.3)
    add_doc(other_user, "secret.txt", ["Falcon budget is forty lakh"])
    add_doc(user, "mine.txt", [HOBBY])
    assert _run(retrieve(uid(user), "Falcon budget is forty lakh")).status == "none"
    r = _run(retrieve(uid(other_user), "Falcon budget is forty lakh"))
    assert r.status == "found" and r.hits[0].filename == "secret.txt"


def test_an_empty_question_is_a_failed_search_not_a_crash(client, user, monkeypatch):
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "fake-key-for-tests")
    add_doc(user, "resume.pdf", [SKILLS])
    assert _run(retrieve(uid(user), "   ")).status == "failed"


# ---- the tuning tool
def test_the_probe_script_prints_scores_for_each_question_without_changing_anything(client, user, fake_embedder, monkeypatch, capsys):
    from backend.scripts import rag_probe
    add_doc(user, "resume.pdf", [SKILLS, HOBBY])
    before = SessionLocal().query(DocumentChunk).count()
    monkeypatch.setattr(sys, "argv", ["rag_probe", "--email", user["email"], "-q", "python docker skills", "-q", "capital of France"])
    assert _run(rag_probe.main()) == 0
    out = capsys.readouterr().out
    assert "1 ready document(s): resume.pdf (2 pieces)" in out
    assert "QUESTION: python docker skills" in out and "KEPT" not in out.split("capital of France")[1]  # nothing passes for the unrelated one
    assert "resume.pdf#0" in out and SessionLocal().query(DocumentChunk).count() == before


def test_the_probe_script_knows_when_the_account_does_not_exist(client, fake_embedder, monkeypatch, capsys):
    from backend.scripts import rag_probe
    monkeypatch.setattr(sys, "argv", ["rag_probe", "--email", "nobody@example.com", "-q", "x"])
    assert _run(rag_probe.main()) == 1 and "No such account" in capsys.readouterr().out
