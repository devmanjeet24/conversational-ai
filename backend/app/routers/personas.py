import os
import json
import logging
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import desc, or_

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user
from backend.app.models.db_models import Conversation, Persona, User
from backend.app.models.schemas import PersonaCreate, PersonaResponse

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/personas",
    tags=["Personas"],
    dependencies=[Depends(get_current_user)]  # login required for all persona routes
)

# Persona Seeder: Seeds the database with pre-configured personas from personas.json if the table is empty
VALID_MEMORY = {"buffer", "summary", "entity", "kg", "hybrid"}
DEFAULT_MEMORY = "hybrid"  # what a persona (or a chat) gets when nothing else says otherwise


# What personas.json recommends for each built-in persona (read once; the file only changes with a new version of the app)
_wanted_memory = None


def _recommended_memory():
    global _wanted_memory
    if _wanted_memory is None:
        json_path = os.path.join(os.path.dirname(__file__), "..", "data", "personas.json")
        try:
            with open(json_path, "r", encoding="utf-8") as f:
                _wanted_memory = {item["id"]: item.get("default_memory") for item in json.load(f)}
        except Exception as e:
            logger.error(f"Could not read personas.json to repair personas: {e}")
            return {}
    return _wanted_memory


# Built-in personas belong to the app (nobody can edit them), so their recommended memory follows personas.json:
# an older version may have saved one that does not exist, or one the app has since changed (General Assistant: buffer -> hybrid).
def repair_builtin_personas(db: Session):
    wanted = _recommended_memory()
    changed = 0
    for persona in db.query(Persona).filter(Persona.is_builtin == True).all():  # noqa: E712
        fix = wanted.get(persona.id)
        if fix in VALID_MEMORY:
            target = fix
        elif persona.default_memory not in VALID_MEMORY:
            target = DEFAULT_MEMORY  # broken, and personas.json has no answer for it
        else:
            continue
        if persona.default_memory != target:
            persona.default_memory = target
            changed += 1
    if changed:
        db.commit()
        logger.info(f"Updated the recommended memory of {changed} built-in persona(s) to match personas.json.")


def seed_default_personas(db: Session):
    count = db.query(Persona).count()
    if count > 0:
        repair_builtin_personas(db)
        return

    json_path = os.path.join(os.path.dirname(__file__), "..", "data", "personas.json")
    if not os.path.exists(json_path):
        return

    try:
        with open(json_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        for item in data:
            persona = Persona(
                id=item["id"],
                name=item["name"],
                avatar=item.get("avatar", "🤖"),
                system_prompt=item["system_prompt"],
                personality=item.get("personality", ""),
                default_memory=item.get("default_memory", DEFAULT_MEMORY),
                temperature=float(item.get("temperature", 0.7)),
                domain=item.get("domain", "general"),
                is_builtin=bool(item.get("is_builtin", True)),
                usage_count=0
            )
            db.add(persona)
        db.commit()
        logger.info(f"Seeded {len(data)} built-in personas from personas.json.")
    except Exception as e:
        logger.error(f"Error seeding default personas: {e}")
        db.rollback()

# List Personas: Retrieves all available personas ordered with built-in templates first followed by popularity
@router.get("", response_model=List[PersonaResponse])
def list_personas(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    # Ensure standard personas are populated on first launch
    seed_default_personas(db)

    personas = db.query(Persona).filter(
        or_(Persona.is_builtin == True, Persona.owner_id == user.id)
    ).order_by(
        desc(Persona.is_builtin),
        desc(Persona.usage_count),
        Persona.name.asc()
    ).all()

    return personas

# Get Persona Detail: Fetches complete configuration and system prompt for a single persona by ID
@router.get("/{persona_id}", response_model=PersonaResponse)
def get_persona(
    persona_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    seed_default_personas(db)
    
    persona = db.query(Persona).filter(
        Persona.id == persona_id,
        or_(Persona.is_builtin == True, Persona.owner_id == user.id)
    ).first()
    if not persona:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, 
            detail=f"Persona '{persona_id}' not found."
        )

    return persona

# Create Persona: Registers a user-defined custom AI personality with dedicated prompt and memory pairing
@router.post("", response_model=PersonaResponse, status_code=status.HTTP_201_CREATED)
def create_persona(
    payload: PersonaCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    # Ids are stored lower-case, so the duplicate check must compare the lower-case id too
    persona_id = payload.id.strip().lower()
    existing = db.query(Persona).filter(Persona.id == persona_id).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, 
            detail=f"Persona with ID '{persona_id}' already exists."
        )

    new_persona = Persona(
        id=persona_id,
        name=payload.name.strip(),
        avatar=payload.avatar.strip(),
        system_prompt=payload.system_prompt.strip(),
        personality=payload.personality.strip(),
        default_memory=payload.default_memory.strip().lower(),
        temperature=payload.temperature,
        domain=payload.domain.strip(),
        is_builtin=False,
        owner_id=user.id,
        usage_count=0
    )

    db.add(new_persona)
    db.commit()
    db.refresh(new_persona)

    return new_persona

# Delete Persona: Deletes a user-created custom persona while preventing deletion of core built-in templates
@router.delete("/{persona_id}", status_code=status.HTTP_200_OK)
def delete_persona(
    persona_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    persona = db.query(Persona).filter(
        Persona.id == persona_id,
        or_(Persona.is_builtin == True, Persona.owner_id == user.id)
    ).first()
    if not persona:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, 
            detail=f"Persona '{persona_id}' not found."
        )

    # Disallow deleting core system personas
    if persona.is_builtin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, 
            detail="Built-in personas cannot be deleted."
        )

    # A persona that chats still use cannot be removed (that would break those chats)
    in_use = db.query(Conversation).filter(Conversation.persona_id == persona.id).count()
    if in_use:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"This persona is used by {in_use} chat{'s' if in_use != 1 else ''}. Switch those chats to another persona first."
        )

    db.delete(persona)
    db.commit()

    return {"status": "deleted", "persona_id": persona_id}
