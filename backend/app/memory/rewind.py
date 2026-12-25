"""Rewind a conversation: delete one message and everything after it, and take back what the memory learned from them.

Used by "edit a sent message" and "regenerate". Memory is cleaned BEFORE the messages go, because the memory rows point at
the message they came from (and that pointer is cleared once the message is deleted).

  knowledge graph  triples that came from the removed messages are deleted
  entities         each entity keeps only the versions that came from kept messages; its text goes back to the newest kept
                   version, and an entity learned only from removed messages is deleted
  summary          a summary written after the cut point may contain removed facts, so it is deleted (it is rebuilt by the
                   usual rule as the chat grows again)
"""
from typing import Dict, Iterable, List, Optional

from sqlalchemy.orm import Session

from backend.app.models.db_models import Attachment, ConversationSummary, Entity, KGTriple, Message

_CHUNK = 400  # keeps "IN (...)" lists small enough for every database


def _chunks(items: List[str]) -> Iterable[List[str]]:
    for i in range(0, len(items), _CHUNK):
        yield items[i:i + _CHUNK]


def rewind_from(db: Session, conversation_id: str, message_id: str) -> Optional[Dict[str, object]]:
    """Delete `message_id` and every later message of the chat. Returns what was removed, or None if the message is not in this chat."""
    messages = (
        db.query(Message).filter(Message.conversation_id == conversation_id).order_by(Message.created_at.asc()).all()
    )
    at = next((i for i, m in enumerate(messages) if m.id == message_id), None)
    if at is None:
        return None
    doomed = [m.id for m in messages[at:]]
    doomed_set = set(doomed)

    removed_triples = 0
    for part in _chunks(doomed):
        removed_triples += (
            db.query(KGTriple)
            .filter(KGTriple.conversation_id == conversation_id, KGTriple.source_message_id.in_(part))
            .delete(synchronize_session=False)
        )

    removed_entities = reverted_entities = 0
    for entity in db.query(Entity).filter(Entity.conversation_id == conversation_id).all():
        history = sorted(entity.history, key=lambda h: h.version)
        kept = [h for h in history if h.source_message_id not in doomed_set]
        if len(kept) == len(history):
            continue  # nothing about this entity came from the removed messages
        if not kept:
            db.delete(entity)  # its history goes with it
            removed_entities += 1
            continue
        for h in history:
            if h not in kept:
                db.delete(h)
        for number, h in enumerate(kept, start=1):
            h.version = number
        entity.description = kept[-1].description_snapshot
        entity.message_count = len(kept)
        reverted_entities += 1

    summary = db.query(ConversationSummary).filter(ConversationSummary.conversation_id == conversation_id).first()
    summary_reset = bool(summary and summary.last_summarized_message_id in doomed_set)
    if summary_reset:
        db.delete(summary)

    # Files of the message being replaced are kept, waiting, so the edited / regenerated question can be sent with them again.
    # Files of every later message go with those messages.
    kept_files = [a.id for a in db.query(Attachment.id).filter(Attachment.message_id == message_id).all()]
    if kept_files:
        db.query(Attachment).filter(Attachment.message_id == message_id).update({Attachment.message_id: None}, synchronize_session=False)
    for part in _chunks(doomed):
        db.query(Attachment).filter(Attachment.message_id.in_(part)).delete(synchronize_session=False)
        db.query(Message).filter(Message.id.in_(part)).delete(synchronize_session=False)
    db.commit()
    return {
        "deleted_messages": len(doomed),
        "removed_triples": removed_triples,
        "removed_entities": removed_entities,
        "reverted_entities": reverted_entities,
        "summary_reset": int(summary_reset),
        "attachment_ids": kept_files,  # waiting again: send them with the new question
    }
