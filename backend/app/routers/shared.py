from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.rate_limit import client_ip, shared_limiter
from backend.app.models.db_models import Conversation

router = APIRouter(prefix="/api/shared", tags=["Shared"])

NOT_FOUND = "This link does not work. It may have been turned off."


# A shared chat, read-only, for anyone who has the link (no login). Only what is said in the chat: no memory, no file contents (names
# only), no ratings, nothing about the owner. An unknown link and a stopped link answer exactly the same.
@router.get("/{token}", response_model=Dict[str, Any])
def read_shared(token: str, request: Request, response: Response, db: Session = Depends(get_db)):
    key = f"shared:{client_ip(request)}"
    shared_limiter.check(key)
    conv = db.query(Conversation).filter(Conversation.share_token == token).first() if 10 <= len(token) <= 64 else None
    if not conv:
        shared_limiter.fail(key)
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=NOT_FOUND)
    # The link is a secret in the address: keep it out of caches, search engines and the Referer header
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Robots-Tag"] = "noindex, nofollow"
    response.headers["Referrer-Policy"] = "no-referrer"
    return {
        "title": conv.title,
        "persona_name": conv.persona.name if conv.persona else "Assistant",
        "shared_at": conv.shared_at.isoformat() if conv.shared_at else None,
        "messages": [
            {
                "role": m.role,
                "content": m.content,
                "created_at": m.created_at.isoformat() if m.created_at else None,
                "attachments": [{"filename": a.filename, "kind": a.kind} for a in m.attachments],
            }
            for m in conv.messages
            if m.role in ("user", "assistant")
        ],
    }
