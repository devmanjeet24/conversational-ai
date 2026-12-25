"""What the memory learned from each of the user's messages, and taking one of those things back.

Every graph triple and every entity version remembers the message it came from. This turns that into a flat list the chat
screen shows under each reply ("Remembered: Alice, Alice leads Falcon") and lets the user forget one item.
"""
from typing import Any, Dict, List

from fastapi import HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from backend.app.models.db_models import Entity, EntityHistory, KGTriple


def learned_items(db: Session, conversation_id: str) -> List[Dict[str, Any]]:
    """[{message_id, kind: 'fact' | 'entity', id, text, note: 'new' | 'updated' | None, removable}] in the order they were learned.

    message_id is the user message the item came from. `id` is the triple id (fact) or the entity-history id (entity).
    """
    items: List[Dict[str, Any]] = []

    triples = (
        db.query(KGTriple)
        .filter(KGTriple.conversation_id == conversation_id, KGTriple.source_message_id.isnot(None))
        .order_by(KGTriple.id)
        .all()
    )
    for t in triples:
        items.append({
            "message_id": t.source_message_id,
            "kind": "fact",
            "id": t.id,
            "text": f"{t.subject} {t.predicate.replace('_', ' ')} {t.object}",
            "note": None,
            "removable": True,
        })

    latest = dict(
        db.query(EntityHistory.entity_id, func.max(EntityHistory.version))
        .join(Entity, Entity.id == EntityHistory.entity_id)
        .filter(Entity.conversation_id == conversation_id)
        .group_by(EntityHistory.entity_id)
        .all()
    )
    rows = (
        db.query(EntityHistory, Entity)
        .join(Entity, Entity.id == EntityHistory.entity_id)
        .filter(Entity.conversation_id == conversation_id, EntityHistory.source_message_id.isnot(None))
        .order_by(EntityHistory.id)
        .all()
    )
    for h, e in rows:
        items.append({
            "message_id": h.source_message_id,
            "kind": "entity",
            "id": h.id,
            "text": e.name,
            "note": "new" if h.version == 1 else "updated",
            # A new entity can always be forgotten. An update only if nothing was added on top of it (else its text is inside later versions).
            "removable": h.version == 1 or h.version == latest.get(e.id),
        })
    return items


def forget_entity_version(db: Session, conversation_id: str, history_id: int) -> None:
    """Take back one entity item: a 'new' entity is deleted; the latest 'update' goes back to the version before it."""
    h = db.query(EntityHistory).filter(EntityHistory.id == history_id).first()
    e = db.query(Entity).filter(Entity.id == h.entity_id).first() if h else None
    if not h or not e or e.conversation_id != conversation_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="That memory item was not found.")
    versions = sorted(e.history, key=lambda x: x.version)
    if h.version == 1:
        db.delete(e)  # the whole entity and its history
    else:
        if h is not versions[-1]:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Later messages added to this entry, so it cannot be taken back on its own.",
            )
        e.description = versions[-2].description_snapshot
        e.message_count = max(1, (e.message_count or 1) - 1)
        db.delete(h)
    db.commit()
