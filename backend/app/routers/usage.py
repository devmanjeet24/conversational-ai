from typing import Any, Dict

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user
from backend.app.core.usage import report
from backend.app.models.db_models import User

router = APIRouter(prefix="/api/usage", tags=["Usage"])


# Usage: the signed-in user's messages, tokens and estimated cost, plus where they stand against the daily limit.
# tz = minutes as given by JavaScript's new Date().getTimezoneOffset(), so "today" and the chart days match the reader's clock.
@router.get("", response_model=Dict[str, Any])
def get_usage(
    tz: int = Query(0, ge=-840, le=840),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return report(db, user.id, tz_offset_minutes=tz)
