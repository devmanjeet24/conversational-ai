"""Knowledge base: indexing an uploaded document (read it, cut it, embed the pieces, store them) and keeping the shelf tidy.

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
BROKEN = "Something went wrong while reading this file. Please try again."
INTERRUPTED = "The server restarted while this file was being read. Please upload it again."
IMAGE_REFUSED = "Images cannot go in the knowledge base. Upload a PDF or a text file."


def _set_status(document_id: str, status: str, error: Optional[str] = None, chunk_count: int = 0) -> None:
    db = SessionLocal()
    try:
        doc = db.get(Document, document_id)
        if doc:  # it may have been deleted while it was being read
            doc.status, doc.error, doc.chunk_count = status, error, chunk_count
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


def _store(document_id: str, user_id: str, chunks, vectors) -> bool:
    """Save the pieces and mark the document ready, in one transaction. False if the document was deleted meanwhile."""
    db = SessionLocal()
    try:
        doc = db.get(Document, document_id)
        if not doc or doc.user_id != user_id:
            return False
        db.add_all([
            DocumentChunk(document_id=document_id, user_id=user_id, position=c.position, text=c.text, token_count=c.token_count, embedding=v)
            for c, v in zip(chunks, vectors)
        ])
        doc.status, doc.error, doc.chunk_count = "ready", None, len(chunks)
        db.commit()
        return True
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def _drop_chunks(document_id: str) -> None:
    db = SessionLocal()
    try:
        db.query(DocumentChunk).filter(DocumentChunk.document_id == document_id).delete(synchronize_session=False)
        db.commit()
    finally:
        db.close()


async def ingest_document(document_id: str, user_id: str, filename: str, data: bytes) -> None:
    """Index one uploaded document. Never raises: every outcome ends in the document's status."""
    try:
        set_usage_context(user_id, None)  # the embedding calls are written down for this person
        chunks, problem = await run_in_threadpool(_extract_and_cut, filename, data)
        if problem:
            return await run_in_threadpool(_set_status, document_id, "failed", problem)
        vectors = await embedder.embed_documents([c.text for c in chunks])
        stored = await run_in_threadpool(_store, document_id, user_id, chunks, vectors)
        if not stored:  # deleted while it was being indexed: nothing may stay behind
            await run_in_threadpool(_drop_chunks, document_id)
    except EmbeddingError as e:
        logger.warning("Indexing a document failed: embedding (%s)", e.reason)
        await run_in_threadpool(_set_status, document_id, "failed", e.text)
    except Exception as e:
        logger.error("Indexing a document failed: %s", type(e).__name__)  # the type only: the message could hold file text
        try:
            await run_in_threadpool(_set_status, document_id, "failed", BROKEN)
        except Exception:
            logger.error("Could not mark a document as failed")


def fail_interrupted() -> int:
    """At startup: documents still "processing" belong to a server that stopped, so they can never finish. Mark them failed."""
    db = SessionLocal()
    try:
        n = db.query(Document).filter(Document.status == "processing").update(
            {Document.status: "failed", Document.error: INTERRUPTED}, synchronize_session=False)
        db.commit()
        return n
    finally:
        db.close()
