"""Usage tracking: what the AI calls cost, and the daily message limit.

A request sets who it is for with set_usage_context(); the LLM client then records every call it makes (tokens in / out) without
knowing about users. The limit counts "message" rows: one per answered chat message, written by the messages router.
"""
import logging
from contextvars import ContextVar
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import func
from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.core.context_manager import count_tokens
from backend.app.core.database import SessionLocal
from backend.app.models.db_models import UsageEvent

logger = logging.getLogger(__name__)

_ctx: ContextVar[Optional[Tuple[str, Optional[str]]]] = ContextVar("usage_ctx", default=None)


def set_usage_context(user_id: str, conversation_id: Optional[str]) -> None:
    _ctx.set((user_id, conversation_id))


def record_usage(kind: str, provider: str, model: str, input_tokens: int, output_tokens: int, estimated: bool = False) -> None:
    """Write one usage row for the current request. Never raises: tracking must not break a chat."""
    ctx = _ctx.get()
    if not ctx:
        return
    db = SessionLocal()
    try:
        db.add(UsageEvent(
            user_id=ctx[0], conversation_id=ctx[1], kind=kind, provider=provider, model=model,
            input_tokens=max(0, int(input_tokens)), output_tokens=max(0, int(output_tokens)), estimated=estimated,
        ))
        db.commit()
    except Exception:
        db.rollback()
        logger.exception("Could not record usage")
    finally:
        db.close()


def record_message() -> None:
    """One answered chat message (what the daily limit counts)."""
    record_usage("message", "", "", 0, 0)


def tokens_of(response: Any, prompt: str, answer: str) -> Tuple[int, int, bool]:
    """(input, output, estimated) for a finished AI call: the provider's own count when it sent one, else counted here."""
    meta = getattr(response, "usage_metadata", None) or {}
    i, o = int(meta.get("input_tokens") or 0), int(meta.get("output_tokens") or 0)
    if i or o:
        return i, o, False
    return count_tokens(prompt), count_tokens(answer), True


# ---------- limit ----------
WINDOW = timedelta(hours=24)


def messages_in_window(db: Session, user_id: str) -> Tuple[int, Optional[datetime]]:
    """(messages sent in the last 24 hours, when the oldest of them stops counting)."""
    since = datetime.now(timezone.utc) - WINDOW
    q = db.query(func.count(UsageEvent.id), func.min(UsageEvent.created_at)).filter(
        UsageEvent.user_id == user_id, UsageEvent.kind == "message", UsageEvent.created_at >= since
    )
    n, oldest = q.one()
    return int(n or 0), _aware(oldest) + WINDOW if oldest else None


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)  # SQLite returns naive datetimes


def limit_status(db: Session, user_id: str) -> Dict[str, Any]:
    limit = settings.DAILY_MESSAGE_LIMIT
    used, frees_at = messages_in_window(db, user_id)
    seconds = max(0, int((frees_at - datetime.now(timezone.utc)).total_seconds())) if frees_at else 0
    return {
        "limit": limit,                      # 0 = no limit
        "used": used,
        "remaining": max(0, limit - used) if limit else None,
        "reached": bool(limit) and used >= limit,
        "frees_in_seconds": seconds,         # until the oldest counted message leaves the 24-hour window
    }


def wait_text(seconds: int) -> str:
    if seconds < 90:
        return "about a minute"
    minutes = round(seconds / 60)
    if minutes < 90:
        return f"about {minutes} minutes"
    return f"about {round(minutes / 60)} hours"


# ---------- report ----------
def cost_usd(provider: str, input_tokens: int, output_tokens: int) -> float:
    if provider == "gemini-embedding":  # embeddings are billed on input only, at their own (lower) price
        return input_tokens * settings.EMBED_PRICE_INPUT / 1_000_000
    pin, pout = (
        (settings.GEMINI_PRICE_INPUT, settings.GEMINI_PRICE_OUTPUT) if provider == "gemini" else (settings.GROQ_PRICE_INPUT, settings.GROQ_PRICE_OUTPUT)
    )
    return (input_tokens * pin + output_tokens * pout) / 1_000_000


def report(db: Session, user_id: str, tz_offset_minutes: int = 0, days: int = 14) -> Dict[str, Any]:
    """Messages, tokens and estimated cost: last 24 hours, this month and the last `days` days, in the reader's time zone.

    tz_offset_minutes is what JavaScript's getTimezoneOffset() returns (minutes UTC is ahead of local time: India = -330).
    """
    tz_offset_minutes = max(-14 * 60, min(14 * 60, int(tz_offset_minutes)))
    local_now = datetime.now(timezone.utc) - timedelta(minutes=tz_offset_minutes)
    today = local_now.date()
    first_day = today - timedelta(days=days - 1)
    month_start = today.replace(day=1)
    # Everything from the earlier of the two starts, as UTC
    local_from = datetime.combine(min(first_day, month_start), datetime.min.time())
    since_utc = (local_from + timedelta(minutes=tz_offset_minutes)).replace(tzinfo=timezone.utc)

    rows: List[UsageEvent] = db.query(UsageEvent).filter(UsageEvent.user_id == user_id, UsageEvent.created_at >= since_utc).all()

    def blank() -> Dict[str, Any]:
        return {"messages": 0, "input_tokens": 0, "output_tokens": 0, "cost_usd": 0.0, "estimated_tokens": False}

    month, by_day = blank(), {first_day + timedelta(days=i): blank() for i in range(days)}
    for e in rows:
        local = (_aware(e.created_at) - timedelta(minutes=tz_offset_minutes)).date()
        buckets = []
        if local >= month_start:
            buckets.append(month)
        if local in by_day:
            buckets.append(by_day[local])
        for b in buckets:
            if e.kind == "message":
                b["messages"] += 1
            else:
                b["input_tokens"] += e.input_tokens
                b["output_tokens"] += e.output_tokens
                b["cost_usd"] += cost_usd(e.provider, e.input_tokens, e.output_tokens)
                b["estimated_tokens"] = b["estimated_tokens"] or e.estimated
    for b in [month, *by_day.values()]:
        b["cost_usd"] = round(b["cost_usd"], 6)
    return {
        "limit": limit_status(db, user_id),
        "month": month,
        "month_label": month_start.strftime("%B %Y"),
        "days": [{"date": d.isoformat(), **v} for d, v in by_day.items()],
        "prices_per_million_tokens": {
            "gemini": {"input": settings.GEMINI_PRICE_INPUT, "output": settings.GEMINI_PRICE_OUTPUT, "model": settings.GEMINI_MODEL},
            "groq": {"input": settings.GROQ_PRICE_INPUT, "output": settings.GROQ_PRICE_OUTPUT, "model": settings.GROQ_MODEL},
        },
    }
