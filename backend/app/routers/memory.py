import logging
from typing import List, Dict, Any, Optional
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user, require_conversation_access
from backend.app.models.db_models import (
    Conversation, Message, Entity, EntityHistory, KGTriple, ConversationSummary, Persona, User
)
from backend.app.models.schemas import (
    EntityResponse, EntityCreate, KGTripleResponse, KGTripleCreate,
    GraphResponse, GraphNode, GraphLink, SummaryResponse, TokenUsageResponse
)
from backend.app.core.context_manager import context_manager, count_tokens
from backend.app.chains.router import route_intent, assemble_system_prompt
from backend.app.core.profile import profile_for_conversation
from backend.app.memory.manager import memory_manager
from backend.app.memory.learned import forget_entity_version, learned_items
from backend.app.llm.client import llm_client

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/conversations/{conversation_id}/memory",
    tags=["Memory Inspection"],
    dependencies=[Depends(require_conversation_access)]  # login + ownership check on every route
)

# Export: this chat's memory on its own, in a clean shape (entities with how each one changed, facts, summaries). Only what belongs to
# this chat: the person's cross-chat ("global") entities are not part of it.
@router.get("/export", response_model=Dict[str, Any])
def export_memory(
    conversation_id: str,
    db: Session = Depends(get_db)
):
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Conversation '{conversation_id}' not found.")
    entities = db.query(Entity).filter(Entity.conversation_id == conversation_id).order_by(Entity.id.asc()).all()
    triples = db.query(KGTriple).filter(KGTriple.conversation_id == conversation_id).order_by(KGTriple.id.asc()).all()
    summary = db.query(ConversationSummary).filter(ConversationSummary.conversation_id == conversation_id).first()
    iso = lambda d: d.isoformat() if d else None  # noqa: E731
    return {
        "chat": {"id": conv.id, "title": conv.title, "memory_type": conv.memory_type},
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "summary": {
            "running": summary.summary_text if summary else None,
            "before_memory_switch": conv.pre_switch_summary,
        },
        "entities": [
            {
                "name": e.name,
                "type": e.entity_type,
                "description": e.description,
                "mentions": e.message_count,
                "last_updated": iso(e.last_updated),
                "versions": [{"version": h.version, "description": h.description_snapshot, "learned_at": iso(h.created_at)} for h in sorted(e.history, key=lambda h: h.version)],
            }
            for e in entities
        ],
        "facts": [{"subject": t.subject, "relation": t.predicate, "object": t.object, "learned_at": iso(t.created_at)} for t in triples],
    }


# List Entities: Retrieves all tracked named entities and their full version evolution timelines (v1 -> v2)
@router.get("/entities", response_model=List[EntityResponse])
def get_entities(
    conversation_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, 
            detail=f"Conversation '{conversation_id}' not found."
        )

    # Fetch conversation-specific entities and global cross-session entities
    entities = db.query(Entity).filter(
        (Entity.conversation_id == conversation_id) |
        ((Entity.is_global == True) & (Entity.user_id == user.id))
    ).order_by(Entity.last_updated.desc()).all()

    return entities

# Add Entity: Allows manual creation or injection of an entity fact into the conversation fact store
@router.post("/entities", response_model=EntityResponse, status_code=status.HTTP_201_CREATED)
def create_entity(
    conversation_id: str,
    payload: EntityCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, 
            detail=f"Conversation '{conversation_id}' not found."
        )

    # Check if entity already exists
    existing = db.query(Entity).filter(
        Entity.conversation_id == conversation_id,
        Entity.name.ilike(payload.name.strip())
    ).first()

    if existing:
        # Evolve existing description and record new snapshot version in timeline
        if payload.description.lower() not in existing.description.lower():
            existing.description = f"{existing.description}; {payload.description.strip()}"
        existing.message_count += 1
        existing.last_updated = datetime.now(timezone.utc)

        new_version = len(existing.history) + 1
        history_entry = EntityHistory(
            entity_id=existing.id,
            version=new_version,
            description_snapshot=existing.description
        )
        db.add(history_entry)
        db.commit()
        db.refresh(existing)
        return existing

    # Create new entity fact
    new_entity = Entity(
        conversation_id=conversation_id if not payload.is_global else None,
        name=payload.name.strip(),
        entity_type=payload.entity_type.strip(),
        description=payload.description.strip(),
        message_count=1,
        is_global=payload.is_global,
        user_id=user.id
    )
    db.add(new_entity)
    db.flush()

    # Record initial version 1 snapshot
    history_entry = EntityHistory(
        entity_id=new_entity.id,
        version=1,
        description_snapshot=new_entity.description
    )
    db.add(history_entry)
    db.commit()
    db.refresh(new_entity)

    return new_entity

# Delete Entity: Removes an entity and its associated version timeline from the fact store
@router.delete("/entities/{entity_id}", status_code=status.HTTP_200_OK)
def delete_entity(
    conversation_id: str,
    entity_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    entity = db.query(Entity).filter(
        Entity.id == entity_id,
        (Entity.conversation_id == conversation_id) |
        ((Entity.is_global == True) & (Entity.user_id == user.id))
    ).first()
    if not entity:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, 
            detail=f"Entity {entity_id} not found."
        )

    db.delete(entity)
    db.commit()
    return {"status": "deleted", "entity_id": entity_id}

# Learned: what the memory picked up from each user message (shown under the replies) ...
@router.get("/learned", response_model=List[Dict[str, Any]])
def list_learned(conversation_id: str, db: Session = Depends(get_db)):
    return learned_items(db, conversation_id)

# ... and taking one entity item back (a graph fact is removed with DELETE /graph/{triple_id})
@router.delete("/learned/entity/{history_id}", status_code=status.HTTP_200_OK)
def forget_learned_entity(conversation_id: str, history_id: int, db: Session = Depends(get_db)):
    forget_entity_version(db, conversation_id, history_id)
    return {"status": "forgotten", "history_id": history_id}

# Get Graph Data: Formats relationship triples into nodes and links format for react-force-graph visualization
@router.get("/graph", response_model=GraphResponse)
def get_graph_data(
    conversation_id: str,
    db: Session = Depends(get_db)
):
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, 
            detail=f"Conversation '{conversation_id}' not found."
        )

    # Explicit order: without ORDER BY the database may return rows in any order, so the graph list would shuffle
    triples = db.query(KGTriple).filter(
        KGTriple.conversation_id == conversation_id
    ).order_by(KGTriple.id.asc()).all()

    nodes_map = {}
    links = []

    for t in triples:
        # Add subject node
        if t.subject not in nodes_map:
            nodes_map[t.subject] = GraphNode(id=t.subject, label=t.subject, type="subject")
        # Add object node
        if t.object not in nodes_map:
            nodes_map[t.object] = GraphNode(id=t.object, label=t.object, type="object")
        # Add directed edge link
        links.append(GraphLink(source=t.subject, target=t.object, label=t.predicate))

    return GraphResponse(
        nodes=list(nodes_map.values()),
        links=links
    )

# Add Triple: Manually creates and injects a (Subject, Predicate, Object) fact into the Knowledge Graph
@router.post("/graph", response_model=KGTripleResponse, status_code=status.HTTP_201_CREATED)
def create_triple(
    conversation_id: str,
    payload: KGTripleCreate,
    db: Session = Depends(get_db)
):
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, 
            detail=f"Conversation '{conversation_id}' not found."
        )

    # Check for duplicate triple
    existing = db.query(KGTriple).filter(
        KGTriple.conversation_id == conversation_id,
        KGTriple.subject.ilike(payload.subject.strip()),
        KGTriple.predicate.ilike(payload.predicate.strip()),
        KGTriple.object.ilike(payload.object.strip())
    ).first()

    if existing:
        return existing

    new_triple = KGTriple(
        conversation_id=conversation_id,
        subject=payload.subject.strip(),
        predicate=payload.predicate.strip(),
        object=payload.object.strip()
    )
    db.add(new_triple)
    db.commit()
    db.refresh(new_triple)

    return new_triple

# Delete Triple: Removes a relationship edge from the Knowledge Graph
@router.delete("/graph/{triple_id}", status_code=status.HTTP_200_OK)
def delete_triple(
    conversation_id: str,
    triple_id: int,
    db: Session = Depends(get_db)
):
    triple = db.query(KGTriple).filter(
        KGTriple.id == triple_id,
        KGTriple.conversation_id == conversation_id
    ).first()
    if not triple:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, 
            detail=f"Graph triple {triple_id} not found."
        )

    db.delete(triple)
    db.commit()
    return {"status": "deleted", "triple_id": triple_id}

# Get Summary: Retrieves the running condensed summary and any pre-switch summary for the conversation
@router.get("/summary", response_model=Dict[str, Any])
def get_summary(
    conversation_id: str,
    db: Session = Depends(get_db)
):
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, 
            detail=f"Conversation '{conversation_id}' not found."
        )

    summary_record = db.query(ConversationSummary).filter(
        ConversationSummary.conversation_id == conversation_id
    ).first()

    return {
        "conversation_id": conv.id,
        "pre_switch_summary": conv.pre_switch_summary,
        "running_summary": summary_record.summary_text if summary_record else None,
        "updated_at": summary_record.updated_at if summary_record else None,
        "tokens": count_tokens(summary_record.summary_text) if summary_record else 0
    }

# Buffer window: which messages the prompt keeps verbatim, how full that window is, and which message is evicted next.
# Uses the same smart middle-truncation as the chat itself, so what the panel shows is what the model sees.
@router.get("/buffer", response_model=Dict[str, Any])
def get_buffer_window(
    conversation_id: str,
    db: Session = Depends(get_db)
):
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Conversation '{conversation_id}' not found."
        )

    messages = db.query(Message).filter(
        Message.conversation_id == conversation_id
    ).order_by(Message.created_at.asc()).all()

    budget = context_manager.recent_budget
    kept, was_truncated, pruned = context_manager.smart_middle_truncate(messages, max_tokens=budget)
    kept_ids = {m.id for m in kept}
    total = len(messages)
    # Eviction order: oldest message in the middle that is neither head (first 2), tail (last 3) nor an entity definition
    head_ids = {m.id for m in messages[:2]}
    tail_ids = {m.id for m in messages[-3:]} if total > 2 else set()
    next_drop_id = None
    for m in messages:
        if m.id in kept_ids and m.id not in head_ids and m.id not in tail_ids and not m.has_entity_definition:
            next_drop_id = m.id
            break

    def tokens_of(m):
        return m.token_count if m.token_count is not None else count_tokens(m.content)

    return {
        "conversation_id": conv.id,
        "budget": budget,
        "used_tokens": sum(tokens_of(m) for m in kept),
        "dropped_count": pruned,
        "was_truncated": was_truncated,
        "messages": [
            {
                "id": m.id,
                "role": m.role,
                "preview": (m.content or "")[:140],
                "tokens": tokens_of(m),
                "retained": m.id in kept_ids,
                "next_drop": m.id == next_drop_id,
                "protected": bool(m.has_entity_definition) or m.id in head_ids or m.id in tail_ids,
            }
            for m in messages
        ],
    }

# Regenerate Summary: Manually triggers Groq utility LLM to synthesize a fresh summary of all past messages
@router.post("/summary/regenerate", response_model=Dict[str, Any])
async def regenerate_summary(
    conversation_id: str,
    db: Session = Depends(get_db)
):
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, 
            detail=f"Conversation '{conversation_id}' not found."
        )

    all_messages = db.query(Message).filter(
        Message.conversation_id == conversation_id
    ).order_by(Message.created_at.asc()).all()

    if not all_messages:
        return {"status": "no_messages", "summary": ""}

    # Call Groq to condense all messages to date
    new_summary = await llm_client.summarize_conversation(
        current_summary=conv.pre_switch_summary or "",
        new_messages=all_messages
    )
    if not new_summary:
        # The summary already saved is left as it is
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="A new summary could not be made right now. The saved one is unchanged."
        )

    summary_record = db.query(ConversationSummary).filter(
        ConversationSummary.conversation_id == conversation_id
    ).first()

    last_msg_id = all_messages[-1].id if all_messages else None
    if not summary_record:
        summary_record = ConversationSummary(
            conversation_id=conversation_id,
            summary_text=new_summary,
            last_summarized_message_id=last_msg_id
        )
        db.add(summary_record)
    else:
        summary_record.summary_text = new_summary
        summary_record.last_summarized_message_id = last_msg_id

    db.commit()
    db.refresh(summary_record)

    return {
        "status": "regenerated",
        "conversation_id": conversation_id,
        "summary": summary_record.summary_text,
        "updated_at": summary_record.updated_at
    }

# Token Usage Audit: Calculates real-time 4,000-token budget allocation breakdown for the frontend telemetry bar
@router.get("/tokens", response_model=TokenUsageResponse)
def get_token_usage(
    conversation_id: str,
    db: Session = Depends(get_db)
):
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, 
            detail=f"Conversation '{conversation_id}' not found."
        )

    persona = db.query(Persona).filter(Persona.id == conv.persona_id).first()
    base_prompt = persona.system_prompt if persona else "You are a versatile AI assistant."

    # Fetch active memory context
    memory_context = memory_manager.get_context(
        conversation=conv,
        current_query="",
        db=db
    )

    # Build system prompt with small_talk default directive
    full_prompt = assemble_system_prompt(base_prompt, "small_talk", memory_context, profile_for_conversation(db, conv))

    # Fetch recent messages and middle truncate
    all_messages = db.query(Message).filter(
        Message.conversation_id == conversation_id
    ).order_by(Message.created_at.asc()).all()

    truncated, _, _ = context_manager.smart_middle_truncate(
        messages=all_messages,
        max_tokens=context_manager.recent_budget
    )

    audit = context_manager.calculate_token_breakdown(
        system_prompt=full_prompt,
        memory_context=memory_context,
        messages=truncated,
        conversation_id=conversation_id
    )

    return TokenUsageResponse(
        conversation_id=conversation_id,
        total_budget=audit["total_budget"],
        system_prompt_tokens=audit["system_prompt_tokens"],
        memory_tokens=audit["memory_tokens"],
        recent_messages_tokens=audit["recent_messages_tokens"],
        generation_reserved_tokens=audit["generation_reserved_tokens"],
        total_used_tokens=audit["total_used_tokens"],
        percentage_used=audit["percentage_used"],
        is_warning=audit["is_warning"]
    )
