import asyncio
import json
import logging
from datetime import datetime, timezone
from typing import List, AsyncIterator, Dict, Any, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session, undefer

from backend.app.core.database import get_db, SessionLocal
from backend.app.core.security import get_current_user, require_conversation_access
from backend.app.core.usage import limit_status, record_message, set_usage_context, wait_text
from backend.app.models.db_models import Attachment, Conversation, Message, User
from backend.app.models.schemas import FeedbackRequest, MessageCreate, MessageResponse
from backend.app.chains.sequential import INTENT_LABELS, execute_sequential_chain, post_turn_update, remember_status
from backend.app.core.context_manager import count_tokens
from backend.app.core.attachments import first_tokens
from backend.app.core.config import settings
from backend.app.core.tools import ToolEvent, ToolTrace, merge_sources, reason_text
from backend.app.memory.rewind import rewind_from

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/conversations",
    tags=["Messages"],
    dependencies=[Depends(require_conversation_access)]  # login + ownership check on every route
)

GENERIC_STREAM_ERROR = "The assistant could not answer right now. Please try again in a moment."
GENERIC_MEMORY_ERROR = "Your message was answered, but the memory could not be updated."
NOT_SAVED_ERROR = "Your answer could not be saved. Please try again."


# A failure before the model is asked. The reader is told which step it was; the reason itself stays in the server log.
def _preparing_error(reported: set) -> str:
    step = "Context" if "context" not in reported else "Lookup" if "lookup" not in reported else "Reason"
    return f"Could not prepare the answer ({step} step). Please try again."


# The question is written down BEFORE the model is called, so a crash or a restart during the answer cannot lose it.
def save_user_message(conversation_id: str, content: str, attachment_ids: Optional[List[str]] = None) -> str:
    db = SessionLocal()
    try:
        msg = Message(conversation_id=conversation_id, role="user", content=content, token_count=count_tokens(content))
        db.add(msg)
        db.flush()
        if attachment_ids:
            db.query(Attachment).filter(Attachment.id.in_(attachment_ids), Attachment.message_id.is_(None)).update({Attachment.message_id: msg.id}, synchronize_session=False)
        db.commit()
        return msg.id
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


# A turn that ended without any reply (the model failed, or the reader left before it said anything) keeps nothing, as before:
# the question goes, and its files become free again so the reader can send them once more.
def discard_unanswered_message(message_id: Optional[str]) -> None:
    if not message_id:
        return
    db = SessionLocal()
    try:
        db.query(Attachment).filter(Attachment.message_id == message_id).update({Attachment.message_id: None}, synchronize_session=False)
        db.query(Message).filter(Message.id == message_id).delete(synchronize_session=False)
        db.commit()
    except Exception as e:
        db.rollback()
        logger.error(f"Removing the unanswered message {message_id} failed: {e}")
    finally:
        db.close()


# When the reader stops the reply (Stop button / closed tab) keep what was said: save the user message and the partial reply.
# The memory update (summary / entities / triples) is skipped for a turn that was cut short.
def save_partial_turn(conversation_id: str, user_query: str, partial_reply: str, attachment_ids: Optional[List[str]] = None, user_message_id: Optional[str] = None, sources: Optional[List[Dict[str, Any]]] = None, tools: Optional[List[Dict[str, Any]]] = None) -> None:
    if not partial_reply.strip():
        discard_unanswered_message(user_message_id)
        return  # nothing was said yet: keep nothing, the client gives the text back
    bg_db = SessionLocal()
    try:
        if not user_message_id:  # (the question is normally saved already, before the model is called)
            user_msg = Message(conversation_id=conversation_id, role="user", content=user_query, token_count=count_tokens(user_query))
            bg_db.add(user_msg)
            bg_db.flush()
            if attachment_ids:
                bg_db.query(Attachment).filter(Attachment.id.in_(attachment_ids), Attachment.message_id.is_(None)).update({Attachment.message_id: user_msg.id}, synchronize_session=False)
        bg_db.add(Message(conversation_id=conversation_id, role="assistant", content=partial_reply, token_count=count_tokens(partial_reply), sources=sources or None, tools=tools or None))
        bg_db.commit()
    except Exception as e:
        bg_db.rollback()
        logger.error(f"Saving the partial turn failed for conversation {conversation_id}: {e}")
    finally:
        bg_db.close()

# What the memory is allowed to learn from: the question plus the first part of each file's text (a small share, so a long file cannot
# flood the entity / fact extraction)
def _with_file_excerpts(user_query: str, files: List[Dict[str, Any]]) -> str:
    texts = [(f["filename"], f["text"]) for f in files if f.get("kind") == "text" and f.get("text")]
    if not texts:
        return user_query
    share = max(1, settings.ATTACHMENT_MEMORY_TOKENS // len(texts))
    return user_query + "".join(f'\n\n[From the file "{name}"]\n{first_tokens(text, share)}' for name, text in texts)


def _stage(name: str, detail: str = "", ok: bool = True) -> str:
    """One progress event of the turn. Only a step name and a short plain sentence: never a prompt, a key or a provider message."""
    return f"data: {json.dumps({'type': 'stage', 'name': name, 'detail': detail, 'ok': ok})}\n\n"


# Event Stream Generator: Streams token chunks, emits live telemetry metadata, then saves the turn and updates the memory
async def stream_chat_turn(
    conversation_id: str, 
    user_query: str, 
    db: Session,
    user_id: Optional[str] = None,
    files: Optional[List[Dict[str, Any]]] = None,
    timezone: Optional[str] = None
) -> AsyncIterator[str]:
    files = files or []
    attachment_ids = [f["id"] for f in files]
    if user_id:
        set_usage_context(user_id, conversation_id)  # every AI call of this turn is written down for this user
    # Write the question down first: if the server stops during the answer, the message is still there
    try:
        user_message_id = save_user_message(conversation_id, user_query, attachment_ids)
    except Exception as e:
        logger.exception(f"Saving the user message failed for conversation {conversation_id}: {e}")
        yield f"data: {json.dumps({'type': 'error', 'error': GENERIC_STREAM_ERROR})}\n\n"
        return
    # The "how I answered" strip: one small event as each step finishes (message, context, lookup, reason, stream, remember)
    yield _stage("message", f"{count_tokens(user_query):,} tokens received")

    # Step 1: Run the sequential pipeline (plain async Python, no LangChain chains) to obtain the token stream and turn metadata.
    # It runs as a task so its context and lookup steps can be reported while it is still working.
    queue: asyncio.Queue = asyncio.Queue()
    trace = ToolTrace()  # what the tools did this turn (filled in while the reply streams)
    reported: set = set()  # the steps that finished, so a failure can name the one that did not

    def on_stage(name: str, detail: str, ok: bool = True) -> None:
        reported.add(name)
        queue.put_nowait((name, detail, ok))

    chain = asyncio.create_task(execute_sequential_chain(
        conversation_id=conversation_id,
        user_query=user_query,
        db=db,
        files=files,
        on_stage=on_stage,
        exclude_message_id=user_message_id,
        tool_trace=trace,
        timezone=timezone,
    ))
    try:
        while True:
            waiter = asyncio.create_task(queue.get())
            await asyncio.wait({chain, waiter}, return_when=asyncio.FIRST_COMPLETED)
            if waiter.done():
                name, detail, ok = waiter.result()
                yield _stage(name, detail, ok)
                continue
            waiter.cancel()
            break
        while not queue.empty():
            yield _stage(*queue.get_nowait())  # (name, detail, ok)
        token_stream, metadata = chain.result()  # raises here if the chain failed, as before
    except (asyncio.CancelledError, GeneratorExit):
        discard_unanswered_message(user_message_id)  # no reply was started: keep nothing
        raise
    except Exception as e:
        logger.exception(f"Preparing the answer failed for conversation {conversation_id}: {e}")
        discard_unanswered_message(user_message_id)  # as for a model error: nothing is kept, so the reader can simply retry
        yield f"data: {json.dumps({'type': 'error', 'error': _preparing_error(reported)})}\n\n"
        return
    finally:
        if not chain.done():
            chain.cancel()  # the reader left while we were still preparing

    # Step 2: Emit initial metadata event (intent, memory type, token audit, truncation status)
    yield f"data: {json.dumps({'type': 'metadata', 'data': metadata})}\n\n"

    # Step 3: Stream generated response tokens in real-time as they are yielded from Gemini
    accumulated_tokens = []
    all_sources = lambda: merge_sources(metadata.get("sources"), trace.sources) or None  # the automatic search's pieces plus the tool's
    try:
        async for token_chunk in token_stream:
            if isinstance(token_chunk, ToolEvent):  # a tool is starting or has finished: tell the page ("Using calculator...")
                yield f"data: {json.dumps({'type': 'tool', 'name': token_chunk.name, 'status': token_chunk.status, 'ok': token_chunk.ok})}\n\n"
                continue
            if not accumulated_tokens:
                used = (metadata.get("token_audit") or {}).get("total_used_tokens")
                kind = INTENT_LABELS.get(metadata.get("intent"), "")  # what kind of message it looked like: this is the Reason step's, not Lookup's
                sent = f"{used:,} tokens sent to the model" if used else "The model started answering"
                tools_ok, what = reason_text(trace)  # what REALLY happened: "Answered directly" or "Used: calculator"
                yield _stage("reason", f"{kind}. {what}. {sent}" if kind else f"{what}. {sent}", tools_ok)
            accumulated_tokens.append(token_chunk)
            yield f"data: {json.dumps({'type': 'token', 'token': token_chunk})}\n\n"
    except (asyncio.CancelledError, GeneratorExit):
        if accumulated_tokens:
            record_message()  # a reply that was cut short still counts
        save_partial_turn(conversation_id, user_query, "".join(accumulated_tokens), attachment_ids, user_message_id, all_sources(), trace.saved())
        raise
    except Exception as e:
        # The real error (it can name the provider, a key or a URL) goes to the server log only
        logger.exception(f"Streaming error for conversation {conversation_id}: {e}")
        discard_unanswered_message(user_message_id)  # a failed turn saves nothing, so the reader can simply retry
        yield f"data: {json.dumps({'type': 'error', 'error': GENERIC_STREAM_ERROR})}\n\n"
        return

    # Step 4: After streaming finishes, save the dialogue turn and update the memory (the reader waits for it, so Remember can tell what was really saved)
    record_message()  # one more answered message (what the daily limit counts)
    assistant_full_reply = "".join(accumulated_tokens)
    words = len(assistant_full_reply.split())
    yield _stage("stream", f"{words:,} word{'s' if words != 1 else ''} streamed")
    bg_db = SessionLocal()
    saved: List[bool] = []  # set once the reply is really in the database
    try:
        post_update_result = await post_turn_update(
            conversation_id=conversation_id,
            user_message=user_query,
            assistant_message=assistant_full_reply,
            db=bg_db,
            attachment_ids=attachment_ids,
            memory_user_message=_with_file_excerpts(user_query, files),
            user_message_id=user_message_id,
            sources=all_sources(),
            tools=trace.saved(),
            on_saved=lambda: saved.append(True)
        )
        if not saved:  # (the chat was deleted while the answer was being written)
            raise RuntimeError("the reply was not saved")
        post_update_result["tools"] = trace.saved() or []  # the page shows these under the reply right away (it reads them from here)
        post_update_result["sources"] = all_sources() or []
        remember_ok, remember_line = remember_status(post_update_result.get("memory_update"))
        yield _stage("remember", remember_line, ok=remember_ok)
        yield f"data: {json.dumps({'type': 'done', 'data': post_update_result})}\n\n"
    except Exception as e:
        if not saved:
            logger.exception(f"Saving the reply failed for conversation {conversation_id}: {e}")
            bg_db.rollback()
            discard_unanswered_message(user_message_id)  # no half turn: the question goes too, and the reader can retry
            yield f"data: {json.dumps({'type': 'error', 'error': NOT_SAVED_ERROR})}\n\n"
            return
        logger.exception(f"Post-turn memory update failed for conversation {conversation_id}: {e}")
        yield _stage("remember", "Memory could not be updated this time", ok=False)
        yield f"data: {json.dumps({'type': 'done', 'error': GENERIC_MEMORY_ERROR})}\n\n"
    finally:
        bg_db.close()

# The files named in a message: they must be this user's own and still waiting (not already sent with another message)
def _load_files(db: Session, user: User, ids: List[str]) -> List[Dict[str, Any]]:
    ids = list(dict.fromkeys(ids))  # the same file twice counts once
    if not ids:
        return []
    if len(ids) > settings.MAX_ATTACHMENTS_PER_MESSAGE:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"At most {settings.MAX_ATTACHMENTS_PER_MESSAGE} files can be sent with one message.")
    rows = (
        db.query(Attachment)
        .options(undefer(Attachment.extracted_text), undefer(Attachment.data))
        .filter(Attachment.id.in_(ids), Attachment.user_id == user.id, Attachment.message_id.is_(None))
        .all()
    )
    if len(rows) != len(ids):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="One of the files is not available any more. Remove it and attach it again.")
    by_id = {r.id: r for r in rows}
    return [
        {"id": i, "filename": by_id[i].filename, "kind": by_id[i].kind, "mime": by_id[i].mime, "text": by_id[i].extracted_text, "data": by_id[i].data}
        for i in ids
    ]


# Send Message: Accepts user input and returns real-time streaming response via Server-Sent Events (SSE)
@router.post("/{conversation_id}/messages")
async def send_message(
    conversation_id: str,
    payload: MessageCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, 
            detail=f"Conversation '{conversation_id}' not found."
        )

    # Daily limit: this many messages in any 24 hours per account
    lim = limit_status(db, user.id)
    if lim["reached"]:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"You have used all {lim['limit']} messages allowed in 24 hours. The next one is free in {wait_text(lim['frees_in_seconds'])}.",
            headers={"Retry-After": str(max(1, lim["frees_in_seconds"]))},
        )

    files = _load_files(db, user, payload.attachment_ids)

    # Return persistent Server-Sent Events (SSE) stream
    return StreamingResponse(
        stream_chat_turn(
            conversation_id=conversation_id,
            user_query=payload.content,
            db=db,
            user_id=user.id,
            files=files,
            timezone=payload.timezone
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no"
        }
    )

# Feedback: the reader's thumb up / down on a reply (value null = take it back). Replies only.
@router.put("/{conversation_id}/messages/{message_id}/feedback", response_model=MessageResponse)
def set_feedback(
    conversation_id: str,
    message_id: str,
    payload: FeedbackRequest,
    db: Session = Depends(get_db)
):
    msg = db.query(Message).filter(Message.id == message_id, Message.conversation_id == conversation_id).first()
    if not msg:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found in this conversation.")
    if msg.role != "assistant":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only replies can be rated.")
    msg.feedback = payload.value
    db.commit()
    db.refresh(msg)
    return msg


# Rewind: deletes this message and everything after it (and what the memory learned from them). Powers "edit message" and "regenerate".
@router.delete("/{conversation_id}/messages/from/{message_id}")
def delete_from_message(
    conversation_id: str,
    message_id: str,
    db: Session = Depends(get_db)
):
    result = rewind_from(db, conversation_id, message_id)
    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Message not found in this conversation."
        )
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if conv:
        conv.updated_at = datetime.now(timezone.utc)
        db.commit()
    return result

# List Messages: Retrieves all messages for a conversation ordered chronologically
@router.get("/{conversation_id}/messages", response_model=List[MessageResponse])
def list_messages(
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

    return messages

# Clear Messages: Clears all dialogue turns from a conversation while preserving settings and persona
@router.delete("/{conversation_id}/messages", status_code=status.HTTP_200_OK)
def clear_messages(
    conversation_id: str,
    db: Session = Depends(get_db)
):
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, 
            detail=f"Conversation '{conversation_id}' not found."
        )

    from sqlalchemy import select
    db.query(Attachment).filter(Attachment.message_id.in_(select(Message.id).where(Message.conversation_id == conversation_id))).delete(synchronize_session=False)
    deleted_count = db.query(Message).filter(Message.conversation_id == conversation_id).delete()
    db.commit()

    return {
        "status": "cleared",
        "conversation_id": conversation_id,
        "deleted_messages_count": deleted_count
    }
