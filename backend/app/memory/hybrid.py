"""Hybrid memory: Summary + Entity + Knowledge graph working together in one chat.

Reading: the three memories each write their block for the prompt. The blocks share the memory budget (30% summary, 35%
entities, 35% graph); a block that needs less than its share gives the rest to the others. A block that is still too long is
shortened (the summary loses its oldest sentences, the lists lose their last lines).

Writing: ONE extraction call finds the entities and the relationships of the turn together, and both memories use that same
answer; the summary refreshes by its usual every-N-messages rule. So Hybrid costs no more utility-LLM calls per turn than
Entity or Graph alone.
"""
import logging
import re
from typing import Any, Dict, List, Tuple

from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.core.context_manager import count_tokens
from backend.app.llm.client import llm_client
from backend.app.core.profile import name_for_conversation
from backend.app.core.user_memory import without_user_scope
from backend.app.memory.base import BaseMemory
from backend.app.memory.entity import EntityMemory
from backend.app.memory.knowledge_graph import KGMemory
from backend.app.memory.summary import SummaryMemory

logger = logging.getLogger(__name__)

# (name, share of the memory budget). The shares add up to 1.
SHARES: List[Tuple[str, float]] = [("summary", 0.30), ("entity", 0.35), ("kg", 0.35)]


def shrink(text: str, budget: int, keep_end: bool = False) -> str:
    """Make `text` fit `budget` tokens. First line (the block title) always stays.

    Lists lose their last lines (the most relevant come first); with keep_end the oldest content goes first instead
    (a summary: its newest sentences are the ones that matter). One line that is still too long is cut at a word.
    """
    if budget <= 0:
        return ""
    if count_tokens(text) <= budget:
        return text
    head, *body = text.split("\n")
    room = budget - count_tokens(head)
    if room <= 0:
        return ""
    kept: List[str] = []
    for line in (reversed(body) if keep_end else body):
        cost = count_tokens(line) + 1  # +1: the line break in front of it
        if cost <= room:
            kept.append(line)
            room -= cost
        elif not kept:
            kept.append(_cut_words(line, room, keep_end))  # the only line there is: cut inside it
            break
        else:
            break
    if keep_end:
        kept.reverse()
    out = "\n".join([head] + [k for k in kept if k])
    while count_tokens(out) > budget and len(kept) > 1:  # joining can still cost a token or two more than counted
        kept.pop(0 if keep_end else -1)
        out = "\n".join([head] + [k for k in kept if k])
    return out


def _cut_words(line: str, room: int, keep_end: bool) -> str:
    words = re.split(r"(\s+)", line)
    out: List[str] = []
    for w in (reversed(words) if keep_end else words):
        if count_tokens("".join(reversed(out) if keep_end else out) + w) > room - 1:
            break
        out.append(w)
    text = "".join(reversed(out) if keep_end else out).strip()
    if not text:
        return ""
    return ("…" + text) if keep_end else (text + "…")


def split_budget(costs: Dict[str, int], total: int) -> Dict[str, int]:
    """Give each block min(its need, its share); what the short blocks do not use is shared among the ones that need more."""
    share = {name: int(total * frac) for name, frac in SHARES}
    grant = {n: min(costs.get(n, 0), share[n]) for n in share}
    spare = total - sum(grant.values())
    hungry = [n for n in share if costs.get(n, 0) > grant[n]]
    while spare > 0 and hungry:
        each = max(1, spare // len(hungry))
        for n in list(hungry):
            add = min(each, costs[n] - grant[n], spare)
            grant[n] += add
            spare -= add
            if grant[n] >= costs[n]:
                hungry.remove(n)
            if spare <= 0:
                break
    return grant


class HybridMemory(BaseMemory):
    def __init__(self, summary: SummaryMemory, entity: EntityMemory, kg: KGMemory):
        super().__init__(memory_type="hybrid")
        self.summary = summary
        self.entity = entity
        self.kg = kg

    def get_memory_context(self, conversation_id: str, current_query: str, db: Session) -> str:
        blocks = {
            "summary": self.summary.get_memory_context(conversation_id, current_query, db),
            "entity": self.entity.get_memory_context(conversation_id, current_query, db),
            "kg": self.kg.get_memory_context(conversation_id, current_query, db),
        }
        costs = {name: count_tokens(text) for name, text in blocks.items() if text}
        if not costs:
            return ""
        grant = split_budget(costs, settings.MEMORY_BUDGET)
        parts = []
        for name, _ in SHARES:
            if name in costs:
                fitted = shrink(blocks[name], grant[name], keep_end=(name == "summary"))
                if fitted:
                    parts.append(fitted)
        return "\n\n".join(parts)

    async def update_memory(
        self,
        conversation_id: str,
        user_message: str,
        assistant_message: str,
        source_message_id: str,
        db: Session,
        skip_user_scope: bool = False,
    ) -> Dict[str, Any]:
        common = dict(
            conversation_id=conversation_id,
            user_message=user_message,
            assistant_message=assistant_message,
            source_message_id=source_message_id,
            db=db,
        )
        result: Dict[str, Any] = {"memory_type": "hybrid"}
        failed: List[str] = []

        extraction = None
        try:
            extraction = await llm_client.extract_entities_and_triples(user_message=user_message, user_name=name_for_conversation(db, conversation_id))
            if skip_user_scope:
                extraction = without_user_scope(extraction)  # those facts went to "About you"
        except Exception:
            logger.exception("Hybrid memory: extraction failed")
            failed += ["entity", "kg"]  # both depend on it

        for name, part, kwargs in (
            ("entity", self.entity, {"extraction": extraction}),
            ("kg", self.kg, {"extraction": extraction}),
            ("summary", self.summary, {}),
        ):
            if name in ("entity", "kg") and name in failed:
                continue  # the extraction they need did not happen
            try:
                result[name] = await part.update_memory(**common, **kwargs)
            except Exception:
                db.rollback()  # a failed part must not leave the shared session unusable for the next one
                logger.exception("Hybrid memory: the %s part failed", name)
                failed.append(name)
        if failed:
            result["failed"] = failed
        if "entity" in failed and "kg" in failed:
            # The facts of this turn were not stored at all: report it like Entity or Graph memory would
            raise RuntimeError("Hybrid memory could not store the facts of this turn")
        return result
