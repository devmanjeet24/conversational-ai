import logging
from datetime import datetime
from typing import List

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user
from backend.app.models.db_models import Conversation, Message, User

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/search", tags=["Search"])

SNIPPET_BEFORE = 40   # characters of context kept before the first match (small, so the match stays visible in a narrow row)
SNIPPET_AFTER = 100   # ... and after it
MAX_WORDS = 6


class MessageHit(BaseModel):
    message_id: str
    conversation_id: str
    conversation_title: str
    is_archived: bool
    role: str
    snippet: str
    created_at: datetime


def _like_escape(word: str) -> str:
    """Make %, _ and the escape character itself match literally (a search for "50%" must not match "50 apples")."""
    return word.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def make_snippet(content: str, words: List[str]) -> str:
    """A short piece of the message around the first match, on one line, with ... where text was cut."""
    text = " ".join(content.split())  # one line: newlines and runs of spaces collapse
    low = text.lower()
    hits = [low.find(w) for w in words if low.find(w) != -1]
    at = min(hits) if hits else 0
    start = max(0, at - SNIPPET_BEFORE)
    if start > 0:  # begin on a word boundary instead of in the middle of a word
        nxt = text.find(" ", start)
        start = nxt + 1 if 0 <= nxt < at else start
    end = min(len(text), at + SNIPPET_AFTER)
    out = text[start:end]
    return ("..." if start > 0 else "") + out + ("..." if end < len(text) else "")


# Search inside messages: every word must appear (any case) in the message. Only the signed-in user's own chats are searched.
@router.get("", response_model=List[MessageHit])
def search_messages(
    q: str = Query(..., min_length=1, max_length=100, description="Words to look for in messages"),
    limit: int = Query(20, ge=1, le=50),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    words = [w for w in q.lower().split() if w][:MAX_WORDS]
    # One letter would match nearly everything: ask for at least 2 characters in total
    if not words or len("".join(words)) < 2:
        return []
    query = (
        db.query(Message, Conversation)
        .join(Conversation, Conversation.id == Message.conversation_id)
        .filter(Conversation.user_id == user.id)
    )
    for w in words:
        query = query.filter(Message.content.ilike(f"%{_like_escape(w)}%", escape="\\"))
    rows = query.order_by(Message.created_at.desc()).limit(limit).all()
    return [
        MessageHit(
            message_id=m.id,
            conversation_id=c.id,
            conversation_title=c.title,
            is_archived=c.is_archived,
            role=m.role,
            snippet=make_snippet(m.content, words),
            created_at=m.created_at,
        )
        for m, c in rows
    ]
