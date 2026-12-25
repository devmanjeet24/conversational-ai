"""Knowledge base: indexing an uploaded document (read it, cut it, save the pieces, embed them) and keeping the shelf tidy.

Runs after the upload has already been answered, so a big file never makes the page wait. The slow parts that hold the CPU
(PDF reading, cutting) and the database writes run in a worker thread, so the event loop (every other person's chat) keeps moving.
A document ends as "ready" or as "failed" with ONE plain sentence; error text from a library or a provider is never stored or shown.
"""
import logging
from typing import Optional

from fastapi.concurrency import run_in_threadpool

from backend.app.core.attachments import MAX_EXTRACT_CHARS, AttachmentError, read_upload
from backend.app.core.config import settings
from backend.app.core.database import SessionLocal
from backend.app.core.rag import chunk_text
from backend.app.core.usage import set_usage_context
from backend.app.llm.embeddings import EmbeddingError, embedder
from backend.app.models.db_models import Document, DocumentChunk

logger = logging.getLogger(__name__)

NO_TEXT = "No readable text was found in this file."
TOO_LONG = "This document is too long. Split it into smaller files."
BROKEN = "Something went wrong while indexing this file. Please try again."
INTERRUPTED = "The server restarted while this file was being read. Please upload it again."
INTERRUPTED_RETRY = "The server restarted while this file was being indexed. Press Retry to finish it."
IMAGE_REFUSED = "Images cannot go in the knowledge base. Upload a PDF or a text file."


def _set_status(document_id: str, status: str, error: Optional[str] = None) -> None:
    db = SessionLocal()
    try:
        doc = db.get(Document, document_id)
        if doc:  # it may have been deleted while it was being read
            doc.status, doc.error = status, error  # chunk_count stays: it says whether the text was saved
            db.commit()
    finally:
        db.close()


def _extract_and_cut(filename: str, data: bytes):
    """(chunks, None) or (None, plain sentence). Blocking: the caller runs it in a thread."""
    try:
        fields = read_upload(filename, data, max_bytes=settings.RAG_MAX_FILE_BYTES)
    except AttachmentError as e:
        return None, str(e)  # these messages are written for the person
    if fields["kind"] != "text":
        return None, IMAGE_REFUSED
    text = fields["extracted_text"] or ""
    if len(text) >= MAX_EXTRACT_CHARS:  # the reader stops there: the rest of the file would silently be missing
        return None, TOO_LONG
    chunks = chunk_text(text)
    if not chunks:
        return None, NO_TEXT
    if len(chunks) > settings.RAG_MAX_CHUNKS:
        return None, TOO_LONG
    return chunks, None


def _save_pieces(document_id: str, user_id: str, chunks) -> bool:
    """Save the text pieces, still without vectors, all in one transaction. False if the document was deleted meanwhile.

    They are saved BEFORE the embedding calls so that a failure there can be retried without uploading the file again.
    Pieces of a document that is not "ready" are never searched."""
    db = SessionLocal()
    try:
        doc = db.get(Document, document_id)
        if not doc or doc.user_id != user_id:
            return False
        db.add_all([
            DocumentChunk(document_id=document_id, user_id=user_id, position=c.position, text=c.text, token_count=c.token_count)
            for c in chunks
        ])
        doc.chunk_count = len(chunks)
        db.commit()
        return True
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def _next_pieces(document_id: str, user_id: str):
    """[(id, text)] of the next pieces that have no vector yet, at most one batch."""
    db = SessionLocal()
    try:
        rows = (
            db.query(DocumentChunk.id, DocumentChunk.text)
            .filter(DocumentChunk.document_id == document_id, DocumentChunk.user_id == user_id, DocumentChunk.embedding.is_(None))
            .order_by(DocumentChunk.position).limit(max(1, settings.EMBED_BATCH)).all()
        )
        return [(r.id, r.text) for r in rows]
    finally:
        db.close()


def _save_vectors(ids, vectors) -> None:
    db = SessionLocal()
    try:
        by_id = dict(zip(ids, vectors))
        for row in db.query(DocumentChunk).filter(DocumentChunk.id.in_(ids)).all():
            row.embedding = by_id[row.id]
        db.commit()
    finally:
        db.close()


def _finish(document_id: str) -> bool:
    """Mark the document ready. False if it was deleted meanwhile."""
    db = SessionLocal()
    try:
        doc = db.get(Document, document_id)
        if not doc:
            return False
        doc.status, doc.error = "ready", None
        db.commit()
        return True
    finally:
        db.close()


def _drop_chunks(document_id: str) -> None:
    db = SessionLocal()
    try:
        db.query(DocumentChunk).filter(DocumentChunk.document_id == document_id).delete(synchronize_session=False)
        db.commit()
    finally:
        db.close()


async def _embed_pieces(document_id: str, user_id: str) -> None:
    """Give every piece that has no vector one, batch by batch (finished batches stay saved), then mark the document ready."""
    while True:
        batch = await run_in_threadpool(_next_pieces, document_id, user_id)
        if not batch:
            break
        vectors = await embedder.embed_documents([text for _, text in batch])
        await run_in_threadpool(_save_vectors, [i for i, _ in batch], vectors)
    if not await run_in_threadpool(_finish, document_id):  # deleted while it was being indexed: nothing may stay behind
        await run_in_threadpool(_drop_chunks, document_id)


async def _or_failed(document_id: str, work) -> None:
    """Run the indexing work. Never raises: a problem ends in the document's status as one plain sentence."""
    try:
        await work
    except EmbeddingError as e:
        logger.warning("Indexing a document failed: embedding (%s)", e.reason)
        await run_in_threadpool(_set_status, document_id, "failed", e.text)
    except Exception as e:
        logger.error("Indexing a document failed: %s", type(e).__name__)  # the type only: the message could hold file text
        try:
            await run_in_threadpool(_set_status, document_id, "failed", BROKEN)
        except Exception:
            logger.error("Could not mark a document as failed")


async def ingest_document(document_id: str, user_id: str, filename: str, data: bytes) -> None:
    """Index one uploaded document. Never raises: every outcome ends in the document's status."""
    async def work():
        set_usage_context(user_id, None)  # the embedding calls are written down for this person
        chunks, problem = await run_in_threadpool(_extract_and_cut, filename, data)
        if problem:
            return await run_in_threadpool(_set_status, document_id, "failed", problem)
        if await run_in_threadpool(_save_pieces, document_id, user_id, chunks):
            await _embed_pieces(document_id, user_id)
    await _or_failed(document_id, work())


async def retry_document(document_id: str, user_id: str) -> None:
    """Finish a failed document whose text was already saved: only the pieces without a vector are sent. Never raises."""
    async def work():
        set_usage_context(user_id, None)
        await _embed_pieces(document_id, user_id)
    await _or_failed(document_id, work())


def fail_interrupted() -> int:
    """At startup: documents still "processing" belong to a server that stopped, so they can never finish. Mark them failed."""
    db = SessionLocal()
    try:
        stuck = db.query(Document).filter(Document.status == "processing")
        n = stuck.filter(Document.chunk_count > 0).update(
            {Document.status: "failed", Document.error: INTERRUPTED_RETRY}, synchronize_session=False)
        n += stuck.filter(Document.chunk_count == 0).update(
            {Document.status: "failed", Document.error: INTERRUPTED}, synchronize_session=False)
        db.commit()
        return n
    finally:
        db.close()
