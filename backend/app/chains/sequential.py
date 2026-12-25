import asyncio
import base64
import json
import logging
from typing import Callable, Dict, Any, List, AsyncIterator, Tuple, Optional
from sqlalchemy.orm import Session
from langchain_core.messages import SystemMessage, HumanMessage, AIMessage, BaseMessage

from backend.app.core.attachments import prompt_block
from backend.app.core.profile import profile_for_conversation
from backend.app.models.db_models import Attachment, Conversation, Message, Persona
from backend.app.memory.manager import memory_manager
from backend.app.chains.router import route_intent, assemble_system_prompt, knowledge_block, tool_guidance
from backend.app.core.config import settings
from backend.app.core.tools import ToolContext, ToolRun, ToolTrace, offered_tools, specs_for_model
from backend.app.core.retrieval import Retrieval, lookup_detail, retrieve, sources_of
from backend.app.core.context_manager import context_manager, count_tokens
from backend.app.llm.client import llm_client, quick_intent

logger = logging.getLogger(__name__)

# Context Builder: Fetches conversation state, resolves persona, and applies Smart Middle-Truncation within the token budget
def prepare_chain_context(
    conversation_id: str, 
    user_query: str, 
    db: Session,
    exclude_message_id: Optional[str] = None
) -> Dict[str, Any]:
    conversation = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conversation:
        raise ValueError(f"Conversation {conversation_id} not found.")

    # Resolve active persona (fallback to General Assistant default if unassigned)
    persona = None
    if conversation.persona_id:
        persona = db.query(Persona).filter(Persona.id == conversation.persona_id).first()
    
    base_system_prompt = (
        persona.system_prompt if persona else 
        "You are a helpful, versatile AI conversational partner."
    )
    temperature = persona.temperature if persona else 0.7

    # Retrieve all historical messages ordered chronologically
    all_messages = db.query(Message).filter(
        Message.conversation_id == conversation_id
    ).order_by(Message.created_at.asc()).all()
    # The newest question is saved before the model is called; it is sent as the current message, so it is not also history
    if exclude_message_id:
        all_messages = [m for m in all_messages if m.id != exclude_message_id]

    # Apply Smart Middle-Truncation against recent messages budget (1,500 tokens)
    truncated_messages, was_truncated, pruned_count = context_manager.smart_middle_truncate(
        messages=all_messages,
        max_tokens=context_manager.recent_budget
    )

    # Fetch active memory context (including any pre-switch summary)
    memory_context = memory_manager.get_context(
        conversation=conversation, 
        current_query=user_query, 
        db=db
    )

    return {
        "conversation": conversation,
        "persona": persona,
        "base_system_prompt": base_system_prompt,
        "temperature": temperature,
        "memory_context": memory_context,
        "user_profile": profile_for_conversation(db, conversation),
        "truncated_messages": truncated_messages,
        "was_truncated": was_truncated,
        "pruned_count": pruned_count
    }

# Message Formatter: Converts database history into LangChain message objects with injected system directives
def format_messages_for_llm(
    system_prompt: str, 
    history_messages: List[Message], 
    current_query: str,
    files: Optional[List[Dict[str, Any]]] = None
) -> List[BaseMessage]:
    formatted: List[BaseMessage] = [SystemMessage(content=system_prompt)]

    for msg in history_messages:
        if msg.role == "user":
            # A file is read in the turn it is attached; later turns only know that it was there (and what the memory kept of it)
            names = ", ".join(a.filename for a in getattr(msg, "attachments", []) or [])
            formatted.append(HumanMessage(content=msg.content + (f"\n[Attached earlier: {names}]" if names else "")))
        elif msg.role == "assistant":
            formatted.append(AIMessage(content=msg.content))

    formatted.append(_current_message(current_query, files or []))
    return formatted


# The newest question: its text, the text of attached files (as quoted data) and attached images (Gemini sees them)
def _current_message(query: str, files: List[Dict[str, Any]]) -> HumanMessage:
    text = query
    for f in files:
        if f["kind"] == "text":
            block, _ = prompt_block(f["filename"], f["text"] or "")
            text += block
    images = [f for f in files if f["kind"] == "image"]
    if not images:
        return HumanMessage(content=text)
    parts: List[Any] = [{"type": "text", "text": text}]
    for f in images:
        b64 = base64.b64encode(f["data"]).decode("ascii")
        parts.append({"type": "image_url", "image_url": {"url": f"data:{f['mime']};base64,{b64}"}})
    return HumanMessage(content=parts)

MEMORY_LABELS = {"buffer": "Buffer", "summary": "Summary", "entity": "Entity", "kg": "Knowledge graph", "hybrid": "Hybrid"}
INTENT_LABELS = {
    "factual_recall": "Looks like a question about facts you shared",
    "analysis": "Looks like a request for analysis",
    "instruction": "Looks like an instruction to carry out",
    "small_talk": "Looks like casual conversation",
}


def context_detail(ctx: Dict[str, Any]) -> str:
    """One line for the Context step: which memory was read and how much of the chat was kept."""
    label = MEMORY_LABELS.get(ctx["conversation"].memory_type, "Memory")
    n = len(ctx["truncated_messages"])
    saved = "saved notes added" if (ctx["memory_context"] or "").strip() else "nothing saved yet"
    return f"{label} memory: {n} recent message{'s' if n != 1 else ''} read, {saved}"


PART_NAMES = {"entity": "Entities", "kg": "Graph", "summary": "Summary", "about_you": "About you"}


def remember_status(result: Dict[str, Any]) -> tuple:
    """(ok, one line) for the Remember step. Any part listed in result["failed"] makes the step failed, and names the part:
    the line never carries error text, only fixed part names."""
    failed = [PART_NAMES.get(k, "Memory") for k in ((result or {}).get("failed") or []) if isinstance(k, str)]
    failed = list(dict.fromkeys(failed))  # same part once, order kept
    detail = remember_detail(result)
    if not failed:
        return True, detail
    head = f"{' and '.join(failed) if len(failed) < 3 else ', '.join(failed[:-1]) + ' and ' + failed[-1]} could not be updated"
    done = "" if detail.startswith("This turn is saved") else f". Saved: {detail[0].lower() + detail[1:]}"
    return False, head + done


def remember_detail(result: Dict[str, Any]) -> str:
    """One line for the Remember step, from what the memory update reported."""
    parts: List[str] = []
    r = result or {}
    parts_src = [r.get(k) for k in ("entity", "kg", "summary") if isinstance(r.get(k), dict)] or [r]
    for x in parts_src:
        new, upd = x.get("new_entities", 0), x.get("updated_entities", 0)
        if new or upd:
            parts.append(f"{new} new and {upd} updated entit{'y' if new + upd == 1 else 'ies'}" if upd else f"{new} new entit{'y' if new == 1 else 'ies'}")
        if x.get("extracted_triples"):
            n = x["extracted_triples"]
            parts.append(f"{n} fact{'s' if n != 1 else ''} linked in the graph")
        if x.get("summarized"):
            parts.append("summary updated")
    about = r.get("about_you") if isinstance(r.get("about_you"), dict) else {}
    if about.get("saved"):
        parts.append(f"{about['saved']} fact{'s' if about['saved'] != 1 else ''} about you saved")
    if about.get("replaced"):
        parts.append(f"{about['replaced']} about-you fact{'s' if about['replaced'] != 1 else ''} changed (the old value is kept as earlier)")
    if about.get("removed"):
        parts.append(f"{about['removed']} about-you fact{'s' if about['removed'] != 1 else ''} taken back")
    if about.get("full"):
        parts.append("About you is full (100 facts): delete some to add more")
    return ", ".join(parts).capitalize() if parts else "This turn is saved. Nothing new to remember"


async def _no_owner() -> Retrieval:
    return Retrieval("no_documents")  # an old chat with no owner has no documents to search


# Pipeline Orchestrator: runs the steps one after another in plain Python (no LangChain chains) and streams tokens from Gemini
async def execute_sequential_chain(
    conversation_id: str, 
    user_query: str, 
    db: Session,
    files: Optional[List[Dict[str, Any]]] = None,
    on_stage: Optional[Callable[..., None]] = None,
    exclude_message_id: Optional[str] = None,
    tool_trace: Optional[ToolTrace] = None,
    timezone: Optional[str] = None
) -> Tuple[AsyncIterator[Any], Dict[str, Any]]:
    # tool_trace: the caller's record of what the tools did (given = the model may use tools; None = it may not, as before).
    # timezone: the browser's timezone for the date tool.
    # on_stage(name, detail, ok) tells the caller each step as it finishes (the "how I answered" strip); it never changes the answer
    report = on_stage or (lambda name, detail, ok=True: None)

    # Step 1: Prepare context, truncate history, and fetch memory
    ctx = prepare_chain_context(conversation_id, user_query, db, exclude_message_id=exclude_message_id)
    report("context", context_detail(ctx))

    # Step 2: Classify intent (what kind of message is it) and, at the same time, search the person's documents (the real Lookup).
    # retrieve() never raises: a failed search is a result that the Lookup step and the prompt both report honestly.
    owner = ctx["conversation"].user_id
    intent, found = await asyncio.gather(
        route_intent(user_query),
        retrieve(owner, user_query) if owner else _no_owner(),
    )
    lookup_ok, lookup_line = lookup_detail(found)
    report("lookup", lookup_line, lookup_ok)

    # Step 2b: Which tools may the model use for this message? None for small talk; the document tool only if there are documents.
    run = None
    if tool_trace is not None and settings.TOOLS_ENABLED:
        names = offered_tools(
            has_documents=found.status in ("found", "none", "failed", "skipped"),
            small_talk=found.status == "skipped" or quick_intent(user_query) == "small_talk",
        )
        if names:
            tool_trace.offered = names
            run = ToolRun(names, ToolContext(owner, conversation_id, timezone), tool_trace, settings.TOOL_MAX_CALLS, settings.TOOL_PHASE_SECONDS)
    tools_note = tool_guidance(run.names, run.max_calls) if run else ""

    # Step 3: Assemble dynamically routed system prompt with intent modifier, memory block, tool guidance and (if any) document excerpts
    knowledge = knowledge_block(found)
    full_system_prompt = assemble_system_prompt(
        base_prompt=ctx["base_system_prompt"],
        intent=intent,
        memory_context=ctx["memory_context"],
        user_profile=ctx["user_profile"],
        knowledge=knowledge,
        tools=tools_note
    )

    # Step 4: Calculate real-time token breakdown for UI telemetry. The excerpts are counted on their own line: the 4,000-token
    # budget is for the chat itself, and Gemini's window holds the documents on top of it.
    token_audit = context_manager.calculate_token_breakdown(
        system_prompt=full_system_prompt.replace(knowledge, "") if knowledge else full_system_prompt,
        memory_context=ctx["memory_context"],
        messages=ctx["truncated_messages"],
        conversation_id=conversation_id
    )

    # Step 5: Format messages for Gemini LLM
    llm_messages = format_messages_for_llm(
        system_prompt=full_system_prompt,
        history_messages=ctx["truncated_messages"],
        current_query=user_query,
        files=files
    )

    # Metadata payload for API and frontend telemetry
    metadata = {
        "conversation_id": conversation_id,
        "intent": intent,
        "memory_type": ctx["conversation"].memory_type,
        "was_truncated": ctx["was_truncated"],
        "pruned_count": ctx["pruned_count"],
        "token_audit": {**token_audit, "knowledge_tokens": count_tokens(knowledge) if knowledge else 0,
                        "tools_tokens": count_tokens(json.dumps(specs_for_model(run.names))) if run else 0},
        "tools_offered": run.names if run else [],
        "lookup": found.status,
        "sources": sources_of(found.hits),
    }

    # Step 6: Create async token stream from Gemini
    if run:
        token_stream = llm_client.astream_chat(messages=llm_messages, temperature=ctx["temperature"], tools=run)
    else:
        token_stream = llm_client.astream_chat(messages=llm_messages, temperature=ctx["temperature"])

    return token_stream, metadata

# Background Persister: Saves dialogue turn to PostgreSQL and triggers background memory updates
async def post_turn_update(
    conversation_id: str, 
    user_message: str, 
    assistant_message: str, 
    db: Session,
    attachment_ids: Optional[List[str]] = None,
    memory_user_message: Optional[str] = None,
    user_message_id: Optional[str] = None,
    sources: Optional[List[Dict[str, Any]]] = None,
    tools: Optional[List[Dict[str, Any]]] = None,
    on_saved: Optional[Callable[[], None]] = None
) -> Dict[str, Any]:
    # on_saved: called once the reply is committed, so the caller can tell "not saved" from "saved, but the memory update failed"
    # sources: the document pieces the reply was based on, saved with it so they can be shown again later
    # user_message_id: the question was already saved before the model was called, so only the reply is saved here
    conversation = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conversation:
        return {"status": "error", "message": f"Conversation {conversation_id} not found."}

    user_token_count = count_tokens(user_message)
    asst_token_count = count_tokens(assistant_message)

    # Persist user message (unless it was saved first, or has since been deleted: then it is saved now)
    user_msg = None
    if user_message_id:
        user_msg = db.query(Message).filter(Message.id == user_message_id, Message.conversation_id == conversation_id).first()
    if user_msg is None:
        user_msg = Message(
            conversation_id=conversation_id,
            role="user",
            content=user_message,
            token_count=user_token_count
        )
        db.add(user_msg)
        db.flush()
    if attachment_ids:
        db.query(Attachment).filter(Attachment.id.in_(attachment_ids), Attachment.message_id.is_(None)).update({Attachment.message_id: user_msg.id}, synchronize_session=False)

    # Persist assistant message
    asst_msg = Message(
        conversation_id=conversation_id,
        role="assistant",
        content=assistant_message,
        token_count=asst_token_count,
        sources=sources or None,
        tools=tools or None
    )
    db.add(asst_msg)
    db.commit()
    if on_saved:
        on_saved()

    # Trigger post-turn memory update (summary condensation, entity evolution, or KG triples extraction)
    memory_update_result = await memory_manager.update(
        conversation=conversation,
        user_message=memory_user_message or user_message,
        assistant_message=assistant_message,
        source_message_id=user_msg.id,
        db=db,
        typed_message=user_message
    )

    return {
        "status": "success",
        "user_message_id": user_msg.id,
        "assistant_message_id": asst_msg.id,
        "memory_update": memory_update_result
    }
