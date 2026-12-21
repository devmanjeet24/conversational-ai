import logging
from typing import Dict, Any, Optional
from sqlalchemy.orm import Session
from backend.app.memory.base import BaseMemory
from backend.app.memory.buffer import BufferMemory
from backend.app.memory.summary import SummaryMemory
from backend.app.memory.entity import EntityMemory
from backend.app.memory.knowledge_graph import KGMemory
from backend.app.memory.hybrid import HybridMemory
from backend.app.models.db_models import Conversation, Message
from backend.app.llm.client import llm_client
from backend.app.core.profile import name_for_conversation
from backend.app.core.user_memory import active_facts, apply_facts, context_block, looks_personal

logger = logging.getLogger(__name__)

class MemoryManager:
    """
    Central Memory Factory & Dispatcher:
    Instantiates and routes memory queries based on conversation settings.
    Dispatches context assembly and post-turn background updates across:
    - BufferMemory
    - SummaryMemory
    - EntityMemory
    - KGMemory
    - HybridMemory (summary + entity + knowledge graph together)
    """

    # Constructor: Initializes the memory factory dictionary with instances of all 4 core memory techniques
    def __init__(self):
        self._instances: Dict[str, BaseMemory] = {
            "buffer": BufferMemory(),
            "summary": SummaryMemory(),
            "entity": EntityMemory(),
            "kg": KGMemory()
        }
        # Hybrid runs the summary, entity and graph memories above together
        self._instances["hybrid"] = HybridMemory(self._instances["summary"], self._instances["entity"], self._instances["kg"])

    # Strategy Resolver: Resolves and returns the matching memory class based on conversation.memory_type (defaults to Buffer)
    def get_memory_strategy(self, memory_type: str) -> BaseMemory:
        return self._instances.get(memory_type.lower(), self._instances["buffer"])

    # Unified Context Dispatcher: Dispatches prompt context retrieval to the active memory strategy in one standard call
    def get_context(
        self, 
        conversation: Conversation, 
        current_query: str, 
        db: Session
    ) -> str:
        parts = []

        # "About you": what the person told us about themselves, read in EVERY chat of theirs (any memory type)
        about_you = context_block(db, conversation.user_id)
        if about_you:
            parts.append(about_you)

        # Prepend the pre-switch summary if the user previously switched memory types mid-conversation
        if conversation.pre_switch_summary:
            parts.append(
                f"[SUMMARY OF PREVIOUS CONVERSATION]\n"
                f"{conversation.pre_switch_summary}"
            )

        # Fetch the active memory technique's own context (entities, triples, summary, or buffer)
        strategy = self.get_memory_strategy(conversation.memory_type)
        technique_context = strategy.get_memory_context(
            conversation_id=conversation.id,
            current_query=current_query,
            db=db
        )
        if technique_context:
            parts.append(technique_context)

        return "\n\n".join(parts)

    # Unified Mutation Dispatcher: Dispatches post-turn background state updates to the active memory strategy
    async def update(
        self, 
        conversation: Conversation, 
        user_message: str, 
        assistant_message: str, 
        source_message_id: str,
        db: Session,
        typed_message: Optional[str] = None
    ) -> Dict[str, Any]:
        # typed_message = only what the person typed (user_message may also carry excerpts of attached files)
        about_you, learned_about_you = await self._learn_about_user(conversation, typed_message if typed_message is not None else user_message, source_message_id, db)
        strategy = self.get_memory_strategy(conversation.memory_type)
        extra = {"skip_user_scope": learned_about_you} if conversation.memory_type in ("entity", "kg", "hybrid") else {}
        result = await strategy.update_memory(
            conversation_id=conversation.id,
            user_message=user_message,
            assistant_message=assistant_message,
            source_message_id=source_message_id,
            db=db,
            **extra
        )
        if about_you is not None:
            result["about_you"] = about_you
            if about_you.get("failed"):
                result["failed"] = list(result.get("failed", [])) + ["about_you"]
        return result

    # "About you" learning: a small, separate helper call on what the person typed, only when it sounds personal, in every chat type.
    # Returns (counts or None, whether it ran). When it ran, facts the full extractor labelled "user" are not stored again in the chat.
    async def _learn_about_user(self, conversation: Conversation, typed_message: str, source_message_id: str, db: Session):
        if not conversation.user_id or not looks_personal(typed_message):
            return None, False
        try:
            known = [(f.key, f.value) for f in active_facts(db, conversation.user_id)[:30]]
            facts = await llm_client.extract_about_user(typed_message, name_for_conversation(db, conversation.id), known)
            return apply_facts(db, conversation.user_id, facts, source_message_id), True
        except Exception:
            db.rollback()  # a failure here must not stop the chat's own memory from being updated
            logger.exception("About-you learning failed for conversation %s", conversation.id)
            return {"failed": True}, False

    # Memory Type Switcher: Generates a summary of past messages and stores it before switching to the new memory technique
    async def switch_memory_type(
        self, 
        conversation_id: str, 
        new_memory_type: str, 
        db: Session
    ) -> Dict[str, Any]:
        conversation = db.query(Conversation).filter(Conversation.id == conversation_id).first()
        if not conversation:
            return {"status": "error", "message": f"Conversation {conversation_id} not found"}

        old_type = conversation.memory_type
        new_type = new_memory_type.lower()

        # Fetch all past messages to generate a one-time summary of what was discussed so far
        all_messages = db.query(Message).filter(
            Message.conversation_id == conversation_id
        ).order_by(Message.created_at.asc()).all()

        pre_summary = conversation.pre_switch_summary or ""  # what we already have stays unless a better one is made
        summary_failed = False
        summary_failed_reason = None
        if all_messages:
            # Generate a single condensed summary of all past messages via Groq utility LLM
            made = await llm_client.summarize_conversation(
                current_summary=conversation.pre_switch_summary or "",
                new_messages=all_messages
            )
            if made:
                pre_summary = made
            else:
                summary_failed = True
                summary_failed_reason = llm_client.helper_problem()  # "no_key" or "error", never provider text
                logger.warning(f"No summary could be made while switching conversation {conversation_id}; the old one is kept.")

        # Store the summary and update the memory type in one commit
        conversation.pre_switch_summary = pre_summary
        conversation.memory_type = new_type
        db.commit()

        logger.info(f"Switched conversation {conversation_id} from '{old_type}' to '{new_type}' with pre-switch summary.")
        return {
            "conversation_id": conversation_id,
            "previous_memory_type": old_type,
            "new_memory_type": new_type,
            "pre_switch_summary": pre_summary,
            "summary_failed": summary_failed,
            "summary_failed_reason": summary_failed_reason
        }

memory_manager = MemoryManager()
