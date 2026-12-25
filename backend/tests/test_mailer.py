"""The real email providers, with the network replaced by fakes: nothing is ever sent from these tests."""
import io
import json
import urllib.error

import pytest

from backend.app.core import mailer
from backend.app.core.config import settings


def _use(monkeypatch, **values):
    for k, v in values.items():
        monkeypatch.setattr(settings, k, v)


def test_resend_posts_the_message_with_the_key_and_a_user_agent(monkeypatch):
    _use(monkeypatch, EMAIL_BACKEND="resend", RESEND_API_KEY="re_test_key", EMAIL_FROM="App <no-reply@example.com>")
    seen = {}

    class Resp:
        status = 200
        def __enter__(self): return self
        def __exit__(self, *a): return False

    def fake_urlopen(req, timeout, context=None):
        seen.update(url=req.full_url, headers=dict(req.header_items()), body=json.loads(req.data), timeout=timeout)
        return Resp()

    monkeypatch.setattr(mailer.urllib.request, "urlopen", fake_urlopen)
    mailer.send_email("ada@example.com", "Reset your password", "link here")
    assert seen["url"] == "https://api.resend.com/emails"
    assert seen["headers"]["Authorization"] == "Bearer re_test_key"
    assert seen["headers"]["User-agent"]
    assert seen["body"] == {"from": "App <no-reply@example.com>", "to": ["ada@example.com"], "subject": "Reset your password", "text": "link here"}
    assert seen["timeout"] == settings.EMAIL_TIMEOUT_SECONDS


def test_resend_refusal_raises_with_the_reason_and_without_the_key(monkeypatch):
    _use(monkeypatch, EMAIL_BACKEND="resend", RESEND_API_KEY="re_secret", EMAIL_FROM="a@example.com")

    def refuse(req, timeout, context=None):
        raise urllib.error.HTTPError(req.full_url, 403, "Forbidden", {}, io.BytesIO(b'{"message":"The example.com domain is not verified."}'))

    monkeypatch.setattr(mailer.urllib.request, "urlopen", refuse)
    with pytest.raises(RuntimeError) as e:
        mailer.send_email("ada@example.com", "s", "b")
    assert "403" in str(e.value) and "not verified" in str(e.value) and "re_secret" not in str(e.value)


@pytest.mark.parametrize("security,cls,starts", [("starttls", "SMTP", True), ("ssl", "SMTP_SSL", False), ("none", "SMTP", False)])
def test_smtp_sends_with_the_chosen_security(monkeypatch, security, cls, starts):
    _use(monkeypatch, EMAIL_BACKEND="smtp", SMTP_HOST="smtp.example.com", SMTP_PORT=587, SMTP_USER="u", SMTP_PASSWORD="p", SMTP_SECURITY=security, EMAIL_FROM="no-reply@example.com")
    calls = []

    class Fake:
        def __init__(self, host, port, timeout=None, context=None): calls.append(("connect", cls, host, port, timeout))
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def starttls(self, context=None): calls.append(("starttls",))
        def login(self, u, p): calls.append(("login", u, p))
        def send_message(self, m): calls.append(("send", m["To"], m["From"], m["Subject"], m.get_content().strip()))

    monkeypatch.setattr(mailer.smtplib, "SMTP", Fake)
    monkeypatch.setattr(mailer.smtplib, "SMTP_SSL", Fake)
    mailer.send_email("ada@example.com", "Reset your password", "link here")
    assert calls[0][:4] == ("connect", cls, "smtp.example.com", 587)
    assert (("starttls",) in calls) is starts
    assert ("login", "u", "p") in calls
    assert calls[-1] == ("send", "ada@example.com", "no-reply@example.com", "Reset your password", "link here")


def test_a_provider_with_missing_settings_raises_instead_of_pretending(monkeypatch):
    _use(monkeypatch, EMAIL_BACKEND="resend", RESEND_API_KEY="", EMAIL_FROM="")
    assert set(mailer.config_problems()) == {"EMAIL_FROM is empty", "RESEND_API_KEY is empty"}
    with pytest.raises(mailer.EmailNotConfigured):
        mailer.send_email("ada@example.com", "s", "b")
    _use(monkeypatch, EMAIL_BACKEND="smtp", SMTP_HOST="", SMTP_USER="u", SMTP_PASSWORD="", EMAIL_FROM="a@example.com")
    assert any("SMTP_HOST" in p for p in mailer.config_problems()) and any("together" in p for p in mailer.config_problems())
    _use(monkeypatch, EMAIL_BACKEND="carrier-pigeon")
    assert "not one of" in mailer.config_problems()[0]


def test_startup_warns_when_reset_emails_cannot_be_delivered(monkeypatch, caplog):
    _use(monkeypatch, EMAIL_BACKEND="console", DEBUG=False)
    with caplog.at_level("WARNING"):
        mailer.warn_if_not_ready()
    assert "will NOT be delivered" in caplog.text
    caplog.clear()
    _use(monkeypatch, EMAIL_BACKEND="resend", RESEND_API_KEY="k", EMAIL_FROM="a@example.com", DEBUG=False, FRONTEND_URL="http://localhost:5173")
    with caplog.at_level("WARNING"):
        mailer.warn_if_not_ready()
    assert "FRONTEND_URL" in caplog.text


def test_the_reset_link_in_the_email_uses_frontend_url(client, user):
    mailer.outbox.clear()
    client.post("/api/auth/forgot-password", json={"email": user["email"]})
    assert mailer.outbox[0].body.count(f"{settings.FRONTEND_URL}/reset-password?token=") == 1


def test_forgot_route_schedules_the_send_as_a_background_task(client, user, monkeypatch):
    import backend.app.routers.auth as auth_router
    from fastapi import BackgroundTasks
    added = []
    orig = BackgroundTasks.add_task
    monkeypatch.setattr(BackgroundTasks, "add_task", lambda self, fn, *a, **k: (added.append(fn.__name__), orig(self, fn, *a, **k))[1])
    client.post("/api/auth/forgot-password", json={"email": user["email"]})
    assert "_issue_reset_link" in added  # the lookup, the new link and the email all happen after the reply


def test_one_inbox_cannot_be_flooded_from_many_addresses(client, user, monkeypatch):
    from backend.app.core.rate_limit import forgot_limiter
    monkeypatch.setattr(settings, "FORGOT_RATE_LIMIT", 3)
    forgot_limiter.clear()
    # the same email from a "new address" each time: the address counter is wiped before every request, the email counter is not
    monkeypatch.setattr(forgot_limiter, "max_failures", 3)
    codes = []
    for i in range(5):
        forgot_limiter.reset("forgot:testclient")
        codes.append(client.post("/api/auth/forgot-password", json={"email": user["email"]}).status_code)
    assert codes == [200, 200, 200, 429, 429]
    forgot_limiter.clear()


def test_requests_at_the_same_moment_still_leave_only_one_working_link(client, user):
    """The jobs run in parallel threads; the lock makes them take turns, so exactly one of the links in the mails still works."""
    import re
    from concurrent.futures import ThreadPoolExecutor
    mailer.outbox.clear()
    from backend.app.routers.auth import _issue_reset_link
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(_issue_reset_link, [user["email"]] * 8))
    assert len(mailer.outbox) == 8
    tokens = [re.search(r"token=([A-Za-z0-9_-]+)", m.body).group(1) for m in mailer.outbox]
    working = []
    for t in tokens:
        r = client.post("/api/auth/reset-password", json={"token": t, "password": "Concurrent#Pass1"})
        if r.status_code == 200:
            working.append(t)
    assert len(working) == 1
