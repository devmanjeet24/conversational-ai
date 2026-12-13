import logging
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session, undefer

from backend.app.core.attachments import AttachmentError, read_upload
from backend.app.core.config import settings
from backend.app.core.database import get_db
from backend.app.core.security import get_current_user
from backend.app.models.db_models import Attachment, User
from backend.app.models.schemas import AttachmentInfo

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/attachments", tags=["Attachments"])

MAX_WAITING = 10  # uploaded but not yet sent, per account
WAITING_HOURS = 1  # an upload that is never sent is removed after this long


def _own(db: Session, user: User, attachment_id: str) -> Attachment:
    a = db.query(Attachment).filter(Attachment.id == attachment_id, Attachment.user_id == user.id).first()
    if not a:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Attachment not found.")  # also for other people's ids
    return a


# Upload: checks the file, takes the text out (PDF, text) or keeps the image, and returns it waiting for its message
@router.post("", response_model=AttachmentInfo, status_code=status.HTTP_201_CREATED)
async def upload_attachment(file: UploadFile = File(...), db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    data = await file.read(settings.MAX_ATTACHMENT_BYTES + 1)  # never read more than one byte past the limit into memory
    try:
        fields = await run_in_threadpool(read_upload, file.filename or "", data)
    except AttachmentError as e:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(e))

    # Uploads that were never sent do not pile up
    stale = datetime.now(timezone.utc) - timedelta(hours=WAITING_HOURS)
    db.query(Attachment).filter(Attachment.user_id == user.id, Attachment.message_id.is_(None), Attachment.created_at < stale).delete(synchronize_session=False)
    waiting = db.query(Attachment).filter(Attachment.user_id == user.id, Attachment.message_id.is_(None)).count()
    if waiting >= MAX_WAITING:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Too many files are waiting to be sent. Send the message or remove some files first.")

    row = Attachment(user_id=user.id, **fields)
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


# An image's bytes (only the owner; images are the only thing that needs to be shown again)
@router.get("/{attachment_id}/content")
def attachment_content(attachment_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    a = _own(db, user, attachment_id)
    if a.kind != "image":
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Attachment not found.")
    db.refresh(a, ["data"])
    return Response(
        content=a.data, media_type=a.mime,
        headers={"Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'"},
    )


# Remove a file that is still waiting for its message
@router.delete("/{attachment_id}", status_code=status.HTTP_200_OK)
def delete_attachment(attachment_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    a = _own(db, user, attachment_id)
    if a.message_id is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This file was already sent. Delete the message instead.")
    db.delete(a)
    db.commit()
    return {"status": "deleted"}
