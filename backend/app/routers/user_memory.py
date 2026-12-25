"""The person's own "About you" memory (user-level facts). It belongs to the account, not to a chat, so it lives under /api/me/memory.

Every route works on the signed-in person's rows only (the id of someone else's fact is simply "not found").
"""
from typing import Dict, Any

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from backend.app.core import user_memory
from backend.app.core.database import get_db
from backend.app.core.security import get_current_user
from backend.app.models.db_models import User
from backend.app.models.schemas import UserMemoryResponse

router = APIRouter(prefix="/api/me/memory", tags=["About you"])


# List: everything remembered about the person, active and earlier
@router.get("", response_model=UserMemoryResponse)
def list_facts(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return UserMemoryResponse(
        facts=user_memory.list_for_user(db, user.id),
        max_active=user_memory.MAX_ACTIVE,
        prompt_max_facts=user_memory.PROMPT_MAX_FACTS,
    )


# Forget one fact (active or earlier)
@router.delete("/{fact_id}", status_code=status.HTTP_200_OK)
def forget_fact(fact_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> Dict[str, Any]:
    if not user_memory.delete_fact(db, user.id, fact_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="That fact was not found.")
    return {"status": "deleted", "fact_id": fact_id}


# Forget everything about the person. The caller must send ?confirm=DELETE so a stray request can never empty the list.
@router.delete("", status_code=status.HTTP_200_OK)
def forget_everything(confirm: str = "", db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> Dict[str, Any]:
    if confirm != "DELETE":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Send confirm=DELETE to forget everything.")
    return {"status": "deleted", "count": user_memory.delete_all(db, user.id)}
