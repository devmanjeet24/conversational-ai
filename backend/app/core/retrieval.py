"""Knowledge base: finding the pieces of the person's documents that answer a question.

  1. The question becomes a vector (embed_query).
  2. The database returns the pieces whose vectors point the most the same way (cosine similarity), ONLY from this person's
     documents: the owner is part of the query itself, not a filter applied afterwards.
  3. Only the top-k pieces are kept, and only those scoring at least the threshold. Without a threshold, "what is the capital of
     France?" would still bring back the 4 least-bad pieces of a resume and the model would be told they are relevant.
  4. The kept pieces are trimmed to a token budget.

The result says honestly what happened (found / nothing relevant / no documents / skipped / failed) so the chat and the "how I
answered" strip can tell the truth. Nothing here ever raises into a chat: a failed search is a result with status "failed".
"""
import logging
from dataclasses import dataclass, field
from typing import List, Optional

from fastapi.concurrency import run_in_threadpool
from sqlalchemy import text
from sqlalchemy.orm import Session

from backend.app.core import database
from backend.app.core.config import settings
from backend.app.core.database import SessionLocal
from backend.app.core.vectors import cosine_similarity, to_literal
from backend.app.llm.client import quick_intent
from backend.app.llm.embeddings import EmbeddingError, embedder
from backend.app.models.db_models import Document, DocumentChunk

logger = logging.getLogger(__name__)

# One query on PostgreSQL. "<=>" is pgvector's cosine DISTANCE (0 = same direction), so similarity is 1 - distance.
# user_id is tested on the chunk AND on its document; only finished documents are searched.
PG_SEARCH_SQL = """
SELECT c.id, c.document_id, d.filename, c.position, c.text, c.token_count,
       1 - (c.embedding <=> CAST(:q AS vector)) AS score
FROM document_chunks c
JOIN documents d ON d.id = c.document_id
WHERE c.user_id = :uid AND d.user_id = :uid AND d.status = 'ready' AND c.embedding IS NOT NULL
ORDER BY c.embedding <=> CAST(:q AS vector)
LIMIT :k
"""


@dataclass
class Hit:
    chunk_id: int
    document_id: str
    filename: str
    position: int
    text: str
    token_count: int
    score: float


@dataclass
class Retrieval:
    # found | none (documents exist, nothing relevant) | no_documents | skipped (small talk) | failed | off (knowledge base unavailable)
    status: str
    hits: List[Hit] = field(default_factory=list)
    reason: Optional[str] = None  # for "failed": the fixed embedding reason code
    best_score: Optional[float] = None  # the best score seen even if it was below the threshold (what to tune the threshold with)
    searched: int = 0  # how many pieces the person has to search


def search_chunks(db: Session, user_id: str, query_vector: List[float], top_k: Optional[int] = None) -> List[Hit]:
    """The top_k most similar pieces of this person's finished documents, best first, with their scores. No threshold here."""
    k = top_k or settings.RAG_TOP_K
    if db.get_bind().dialect.name == "postgresql":
        try:
            with db.begin_nested():  # a savepoint: if this setting does not exist, only it is undone
                # Keep scanning the index until k rows that pass the owner filter are found (pgvector 0.8+); otherwise a small
                # owner's rows can be missed behind other people's closer ones.
                db.execute(text("SET LOCAL hnsw.iterative_scan = strict_order"))
        except Exception:
            pass
        rows = db.execute(text(PG_SEARCH_SQL), {"q": to_literal(query_vector), "uid": user_id, "k": k}).mappings().all()
        return [Hit(r["id"], r["document_id"], r["filename"], r["position"], r["text"], r["token_count"], float(r["score"])) for r in rows]

    # SQLite (the automated tests): the same answer worked out in Python
    pairs = (
        db.query(DocumentChunk, Document.filename)
        .join(Document, Document.id == DocumentChunk.document_id)
        .filter(DocumentChunk.user_id == user_id, Document.user_id == user_id, Document.status == "ready", DocumentChunk.embedding.isnot(None))
        .all()
    )
    scored = [Hit(c.id, c.document_id, name, c.position, c.text, c.token_count, cosine_similarity(query_vector, c.embedding)) for c, name in pairs]
    scored.sort(key=lambda h: (-h.score, h.document_id, h.position))
    return scored[:k]


def keep_relevant(hits: List[Hit], threshold: Optional[float] = None, max_tokens: Optional[int] = None) -> List[Hit]:
    """Only pieces at or above the threshold, as many as fit the token budget (the best one is always kept if it passes)."""
    threshold = settings.RAG_MIN_SCORE if threshold is None else threshold
    budget = settings.RAG_MAX_TOKENS if max_tokens is None else max_tokens
    kept: List[Hit] = []
    used = 0
    for h in sorted(hits, key=lambda h: -h.score):
        if h.score < threshold:
            break
        if kept and used + h.token_count > budget:
            continue  # a smaller, lower-ranked piece may still fit
        kept.append(h)
        used += h.token_count
    return kept


SNIPPET_CHARS = 160


def sources_of(hits: List[Hit]) -> List[dict]:
    """What is shown under an answer and saved with it: the file, where in it, a short snippet and the score. Never the whole piece."""
    out = []
    for h in hits:
        snippet = " ".join(h.text.split())
        out.append({
            "document_id": h.document_id, "filename": h.filename, "position": h.position,
            "snippet": snippet if len(snippet) <= SNIPPET_CHARS else snippet[:SNIPPET_CHARS].rstrip() + "...",
            "score": round(h.score, 3),
        })
    return out


def lookup_detail(r: "Retrieval") -> tuple:
    """(ok, one plain sentence) for the Lookup step: what really happened to the knowledge-base search."""
    if r.status == "found":
        names = list(dict.fromkeys(h.filename for h in r.hits))
        shown = names[0] if len(names) == 1 else f"{names[0]} and {len(names) - 1} other file{'s' if len(names) > 2 else ''}"
        n = len(r.hits)
        return True, f"Found {n} chunk{'s' if n != 1 else ''} from {shown}"
    if r.status == "none":
        return True, "No relevant document found"
    if r.status == "skipped":
        return True, "Small talk, so your documents were not searched"
    if r.status == "failed":
        from backend.app.llm.embeddings import REASON_TEXT
        return False, f"Document search failed: {REASON_TEXT.get(r.reason or 'error', REASON_TEXT['error'])} Answered without it"
    if r.status == "off":
        return True, "The knowledge base is switched off on this server"
    return True, "No documents uploaded, so nothing to search"


def _count_and_search(user_id: str, vector: Optional[List[float]]):
    """(ready documents, pieces) for the person; and the hits when a vector is given. Own session: runs in a worker thread."""
    db = SessionLocal()
    try:
        docs = db.query(Document).filter(Document.user_id == user_id, Document.status == "ready").count()
        if vector is None or not docs:
            return docs, []
        return docs, search_chunks(db, user_id, vector)
    finally:
        db.close()


async def retrieve(user_id: str, question: str) -> Retrieval:
    """Everything a chat turn needs from the knowledge base. Never raises."""
    try:
        if not database.vector_ready:
            return Retrieval("off")
        docs, _ = await run_in_threadpool(_count_and_search, user_id, None)
        if not docs:
            return Retrieval("no_documents")  # nothing to search: no embedding call is made, no time or money spent
        if quick_intent(question) == "small_talk":
            return Retrieval("skipped", searched=docs)
        try:
            vector = await embedder.embed_query(question)
        except EmbeddingError as e:
            return Retrieval("failed", reason=e.reason, searched=docs)
        _, hits = await run_in_threadpool(_count_and_search, user_id, vector)
        kept = keep_relevant(hits)
        best = max((h.score for h in hits), default=None)
        return Retrieval("found" if kept else "none", hits=kept, best_score=best, searched=docs)
    except Exception as e:
        logger.error("Knowledge-base search failed: %s", type(e).__name__)  # the type only: the message could hold document text
        return Retrieval("failed", reason="error")
