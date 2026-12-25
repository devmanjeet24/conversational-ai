import hashlib
import logging

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from backend.app.core import database
from backend.app.core.attachments import AttachmentError, clean_filename, read_upload
from backend.app.core.config import settings
from backend.app.core.database import get_db
from backend.app.core.knowledge import IMAGE_REFUSED, ingest_document, retry_document
from backend.app.core.security import get_current_user
from backend.app.llm.embeddings import REASON_TEXT, embedder
from backend.app.models.db_models import Document, DocumentChunk, User
from backend.app.models.schemas import DocumentInfo, DocumentList

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/documents", tags=["Knowledge base"])


def _need_knowledge_base() -> None:
    if not database.vector_ready:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="The knowledge base is not available on this server.")


def _own(db: Session, user: User, document_id: str) -> Document:
    d = db.query(Document).filter(Document.id == document_id, Document.user_id == user.id).first()
    if not d:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")  # also for other people's ids
    return d


def _need_free_slot(db: Session, user: User, then: str) -> None:
    busy = db.query(Document).filter(Document.user_id == user.id, Document.status == "processing").count()
    if busy >= settings.RAG_MAX_PROCESSING:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=f"Some documents are still being read. Wait a moment, then {then}.")


def _drop(db: Session, doc: Document) -> None:
    db.query(DocumentChunk).filter(DocumentChunk.document_id == doc.id, DocumentChunk.user_id == doc.user_id).delete(synchronize_session=False)
    db.delete(doc)


# The shelf: this person's documents, newest first, with the limits the page shows
@router.get("", response_model=DocumentList)
def list_documents(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    limits = dict(max_documents=settings.RAG_MAX_DOCUMENTS, max_file_mb=settings.RAG_MAX_FILE_BYTES // (1024 * 1024), max_chunks=settings.RAG_MAX_CHUNKS)
    if not database.vector_ready:
        return DocumentList(documents=[], available=False, **limits)
    docs = db.query(Document).filter(Document.user_id == user.id).order_by(Document.created_at.desc()).all()
    return DocumentList(documents=docs, **limits)


# Upload: checks what can be checked at once, answers "processing", and indexes the file in the background
@router.post("", response_model=DocumentInfo, status_code=status.HTTP_202_ACCEPTED)
async def upload_document(background: BackgroundTasks, file: UploadFile = File(...), db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _need_knowledge_base()
    if not embedder.available():
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=REASON_TEXT["no_key"])
    data = await file.read(settings.RAG_MAX_FILE_BYTES + 1)  # never more than one byte past the limit in memory
    name = clean_filename(file.filename or "")

    if not data:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="This file is empty.")
    if len(data) > settings.RAG_MAX_FILE_BYTES:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail=f"This file is larger than {settings.RAG_MAX_FILE_BYTES // (1024 * 1024)} MB.")
    if not data.startswith(b"%PDF-"):
        # Anything but a PDF is cheap to check now, so a wrong file is refused at once. (A PDF is read in the background.)
        try:
            fields = await run_in_threadpool(read_upload, name, data, settings.RAG_MAX_FILE_BYTES)
        except AttachmentError as e:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(e))
        if fields["kind"] != "text":
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=IMAGE_REFUSED)

    # The same file again (by content, not by name), among this person's own documents only: nobody learns what others have
    digest = hashlib.sha256(data).hexdigest()
    same = db.query(Document).filter(Document.user_id == user.id, Document.content_hash == digest).all()
    kept = next((d for d in same if d.status != "failed"), None)
    if kept:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f'You already have this file as "{kept.filename}".')

    total = db.query(Document).filter(Document.user_id == user.id).count() - len(same)  # a failed copy of this file is replaced below
    if total >= settings.RAG_MAX_DOCUMENTS:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"You can keep {settings.RAG_MAX_DOCUMENTS} documents. Delete one to add another.")
    _need_free_slot(db, user, "upload the next one")

    for old in same:
        _drop(db, old)
    doc = Document(user_id=user.id, filename=name, mime="application/pdf" if data.startswith(b"%PDF-") else "text/plain", size_bytes=len(data), status="processing", content_hash=digest)
    db.add(doc)
    db.commit()
    db.refresh(doc)
    info = DocumentInfo.model_validate(doc)
    background.add_task(ingest_document, doc.id, user.id, name, data)
    return info


@router.get("/{document_id}", response_model=DocumentInfo)
def get_document(document_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _need_knowledge_base()
    return _own(db, user, document_id)


# Retry: a document that failed after its text was read. Only the pieces that are still missing a vector are sent again.
@router.post("/{document_id}/retry", response_model=DocumentInfo, status_code=status.HTTP_202_ACCEPTED)
def retry(document_id: str, background: BackgroundTasks, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _need_knowledge_base()
    doc = _own(db, user, document_id)
    if not embedder.available():
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=REASON_TEXT["no_key"])
    if not doc.can_retry:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This document cannot be retried. If it failed, upload it again.")
    _need_free_slot(db, user, "try again")
    # Only one request can turn "failed" into "processing", so a double click never indexes twice
    won = db.query(Document).filter(Document.id == doc.id, Document.status == "failed").update(
        {Document.status: "processing", Document.error: None}, synchronize_session=False)
    db.commit()
    db.refresh(doc)
    if won:
        background.add_task(retry_document, doc.id, user.id)
    info = DocumentInfo.model_validate(doc)
    return info


# Delete: the document and all its pieces (also while it is still being indexed: the indexer then drops what it had)
@router.delete("/{document_id}", status_code=status.HTTP_200_OK)
def delete_document(document_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _need_knowledge_base()
    doc = _own(db, user, document_id)
    _drop(db, doc)
    db.commit()
    return {"status": "deleted"}
