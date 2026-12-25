import asyncio
import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from backend.app.core import usage as usage_mod
from backend.app.core.config import settings
from backend.app.core.database import SessionLocal
from backend.app.llm.client import llm_client
from backend.app.models.db_models import UsageEvent


def _fake_reply(monkeypatch, text="ok"):
    async def fake(messages, temperature=0.7):
        yield text
    monkeypatch.setattr(llm_client, "astream_chat", fake)


def _send(client, user, conv_id, text="hello"):
    with client.stream("POST", f"/api/conversations/{conv_id}/messages", headers=user["headers"], json={"content": text}) as r:
        status = r.status_code
        body = "".join(r.iter_text())
        return status, body, r.headers


def _uid(client, user):
    return client.get("/api/auth/me", headers=user["headers"]).json()["id"]


def _events(uid, kind=None):
    db = SessionLocal()
    try:
        q = db.query(UsageEvent).filter(UsageEvent.user_id == uid)
        if kind:
            q = q.filter(UsageEvent.kind == kind)
        return q.order_by(UsageEvent.id).all()
    finally:
        db.close()


def _add(uid, kind="message", when=None, provider="", ti=0, to=0, estimated=False):
    db = SessionLocal()
    try:
        db.add(UsageEvent(user_id=uid, kind=kind, provider=provider, model="m", input_tokens=ti, output_tokens=to, estimated=estimated,
                          created_at=when or datetime.now(timezone.utc)))
        db.commit()
    finally:
        db.close()


def _usage(client, user, tz=0):
    r = client.get(f"/api/usage?tz={tz}", headers=user["headers"])
    assert r.status_code == 200, r.text
    return r.json()


# ---------- the daily limit ----------
def test_the_limit_blocks_the_next_message_with_a_clear_429(client, user, conv, monkeypatch):
    _fake_reply(monkeypatch)
    monkeypatch.setattr(settings, "DAILY_MESSAGE_LIMIT", 2)
    assert _send(client, user, conv["id"])[0] == 200
    assert _send(client, user, conv["id"])[0] == 200
    status, body, headers = _send(client, user, conv["id"])
    assert status == 429
    assert "all 2 messages allowed in 24 hours" in body and "free in" in body
    assert int(headers["retry-after"]) > 0
    assert len(client.get(f"/api/conversations/{conv['id']}/messages", headers=user["headers"]).json()) == 4  # the blocked one was not saved


def test_the_limit_is_per_account(client, user, other_user, conv, monkeypatch):
    _fake_reply(monkeypatch)
    monkeypatch.setattr(settings, "DAILY_MESSAGE_LIMIT", 1)
    assert _send(client, user, conv["id"])[0] == 200
    assert _send(client, user, conv["id"])[0] == 429
    other_conv = client.post("/api/conversations", headers=other_user["headers"], json={"title": "o"}).json()
    assert _send(client, other_user, other_conv["id"])[0] == 200


def test_zero_means_no_limit(client, user, conv, monkeypatch):
    _fake_reply(monkeypatch)
    monkeypatch.setattr(settings, "DAILY_MESSAGE_LIMIT", 0)
    assert all(_send(client, user, conv["id"])[0] == 200 for _ in range(4))
    assert _usage(client, user)["limit"]["reached"] is False


def test_deleting_chats_does_not_give_the_messages_back(client, user, conv, monkeypatch):
    _fake_reply(monkeypatch)
    monkeypatch.setattr(settings, "DAILY_MESSAGE_LIMIT", 1)
    assert _send(client, user, conv["id"])[0] == 200
    assert client.delete(f"/api/conversations/{conv['id']}", headers=user["headers"]).status_code in (200, 204)
    fresh = client.post("/api/conversations", headers=user["headers"], json={"title": "again"}).json()
    assert _send(client, user, fresh["id"])[0] == 429


def test_messages_older_than_24_hours_stop_counting(client, user, conv, monkeypatch):
    _fake_reply(monkeypatch)
    monkeypatch.setattr(settings, "DAILY_MESSAGE_LIMIT", 2)
    uid = _uid(client, user)
    _add(uid, when=datetime.now(timezone.utc) - timedelta(hours=25))
    _add(uid, when=datetime.now(timezone.utc) - timedelta(hours=23, minutes=50))
    lim = _usage(client, user)["limit"]
    assert lim["used"] == 1 and lim["remaining"] == 1 and lim["reached"] is False
    assert 0 < lim["frees_in_seconds"] <= 15 * 60  # the 23h50m old one leaves the window in about ten minutes
    assert _send(client, user, conv["id"])[0] == 200
    assert _send(client, user, conv["id"])[0] == 429


def test_a_failed_turn_does_not_use_up_a_message(client, user, conv, monkeypatch):
    async def boom(messages, temperature=0.7):
        raise RuntimeError("provider down")
        yield  # pragma: no cover
    monkeypatch.setattr(llm_client, "astream_chat", boom)
    monkeypatch.setattr(settings, "DAILY_MESSAGE_LIMIT", 1)
    _send(client, user, conv["id"])
    assert _usage(client, user)["limit"]["used"] == 0
    _fake_reply(monkeypatch)
    assert _send(client, user, conv["id"])[0] == 200


def test_the_limit_needs_login_and_the_usage_page_too(client):
    assert client.get("/api/usage").status_code == 401


# ---------- the numbers ----------
def test_report_groups_by_the_readers_day_and_prices_each_provider(client, user, monkeypatch):
    monkeypatch.setattr(settings, "GEMINI_PRICE_INPUT", 1.0)
    monkeypatch.setattr(settings, "GEMINI_PRICE_OUTPUT", 2.0)
    monkeypatch.setattr(settings, "GROQ_PRICE_INPUT", 0.5)
    monkeypatch.setattr(settings, "GROQ_PRICE_OUTPUT", 1.0)
    uid = _uid(client, user)
    now = datetime.now(timezone.utc)
    # 23:30 UTC the day before yesterday is already the next day in India (UTC+5:30, offset -330)
    late = (now - timedelta(days=2)).replace(hour=23, minute=30, second=0, microsecond=0)
    _add(uid, "message", when=late)
    _add(uid, "chat", when=late, provider="gemini", ti=1_000_000, to=500_000)       # 1 + 1 = $2.00
    _add(uid, "extract", when=late, provider="groq", ti=2_000_000, to=1_000_000, estimated=True)  # 1 + 1 = $2.00
    utc = _usage(client, user, tz=0)
    ist = _usage(client, user, tz=-330)
    # real dates, not "days ago": from 18:30 to midnight UTC it is already tomorrow in India, so the two reports end on different days
    day = lambda rep, date: next(d for d in rep["days"] if d["date"] == date.isoformat())  # noqa: E731
    utc_day, next_day = late.date(), late.date() + timedelta(days=1)
    assert day(utc, utc_day)["messages"] == 1 and day(ist, utc_day)["messages"] == 0
    assert day(ist, next_day)["messages"] == 1  # the same message, one local day later
    d = day(utc, utc_day)
    assert (d["input_tokens"], d["output_tokens"]) == (3_000_000, 1_500_000)
    assert d["cost_usd"] == pytest.approx(4.0)
    assert d["estimated_tokens"] is True
    assert len(utc["days"]) == 14 and utc["prices_per_million_tokens"]["gemini"]["input"] == 1.0


def test_this_month_adds_up_only_this_month_and_only_my_events(client, user, other_user):
    uid, other = _uid(client, user), _uid(client, other_user)
    now = datetime.now(timezone.utc)
    _add(uid, "message")
    _add(uid, "message")
    _add(uid, "chat", provider="gemini", ti=10, to=20)
    _add(uid, "message", when=now - timedelta(days=70))  # long ago: in no bucket
    _add(other, "message")
    m = _usage(client, user)["month"]
    assert m["messages"] == 2 and (m["input_tokens"], m["output_tokens"]) == (10, 20)
    assert _usage(client, other_user)["month"]["messages"] == 1


def test_the_time_zone_value_is_checked(client, user):
    assert client.get("/api/usage?tz=99999", headers=user["headers"]).status_code == 422
    assert client.get("/api/usage?tz=abc", headers=user["headers"]).status_code == 422


# ---------- recording real AI calls ----------
class FakeUtility:
    def __init__(self, usage=True):
        self.usage = usage

    def bind(self, **kw):
        return self

    async def ainvoke(self, messages):
        meta = {"input_tokens": 120, "output_tokens": 30, "total_tokens": 150} if self.usage else None
        return SimpleNamespace(content='{"entities": [], "triples": []}', usage_metadata=meta)


def _run(coro):
    return asyncio.run(coro)


def test_a_utility_call_is_recorded_with_the_providers_own_token_count(client, user, monkeypatch):
    uid = _uid(client, user)
    monkeypatch.setattr(llm_client, "_utility_llm", FakeUtility())
    usage_mod.set_usage_context(uid, None)
    _run(llm_client.extract_entities_and_triples("hello"))
    [e] = _events(uid, "extract")
    assert (e.input_tokens, e.output_tokens, e.estimated) == (120, 30, False)


def test_when_the_provider_sends_no_count_the_app_estimates_and_says_so(client, user, monkeypatch):
    uid = _uid(client, user)
    monkeypatch.setattr(llm_client, "_utility_llm", FakeUtility(usage=False))
    usage_mod.set_usage_context(uid, None)
    _run(llm_client.summarize_conversation("", [SimpleNamespace(role="user", content="hello there")]))
    [e] = _events(uid, "summary")
    assert e.estimated is True and e.input_tokens > 0 and e.output_tokens > 0


def test_without_a_user_nothing_is_recorded(client, user, monkeypatch):
    uid = _uid(client, user)
    monkeypatch.setattr(llm_client, "_utility_llm", FakeUtility())
    usage_mod._ctx.set(None)
    _run(llm_client.classify_intent("Compare these two designs in depth"))
    assert _events(uid) == []


class FakeGemini:
    """Streams like Gemini: each piece carries only its own part of the token count."""
    async def astream(self, messages):
        yield SimpleNamespace(content="Hello there", usage_metadata={"input_tokens": 8, "output_tokens": 2})
        yield SimpleNamespace(content=", friend!", usage_metadata={"input_tokens": 0, "output_tokens": 3})
        yield SimpleNamespace(content="", usage_metadata=None)


def test_a_chat_turn_adds_up_the_streamed_token_counts(client, user, conv, monkeypatch):
    monkeypatch.setattr(llm_client, "get_primary_llm", lambda temperature=0.7: FakeGemini())
    monkeypatch.setattr(llm_client, "_utility_llm", None)  # no background calls: only the chat itself
    assert _send(client, user, conv["id"])[0] == 200
    uid = _uid(client, user)
    [chat] = _events(uid, "chat")
    assert (chat.provider, chat.input_tokens, chat.output_tokens, chat.estimated) == ("gemini", 8, 5, False)
    assert len(_events(uid, "message")) == 1
    assert chat.conversation_id == conv["id"]


def test_deleting_the_account_removes_its_usage_rows(client, user):
    uid = _uid(client, user)
    _add(uid)
    assert client.delete("/api/auth/me?confirm=DELETE", headers=user["headers"]).status_code == 200
    assert _events(uid) == []
