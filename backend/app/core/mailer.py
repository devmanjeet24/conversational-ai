"""Sends the emails the app needs (for now: the password reset link).

EMAIL_BACKEND picks how (see core/config.py):
  console  nothing leaves this computer. With DEBUG on, the whole message, link included, is printed in the server console so you
           can click it while developing. With DEBUG off the link is NOT printed (it would hand over the account to anyone who
           can read the logs); only a warning says that no email service is configured.
  resend   Resend's HTTPS API (RESEND_API_KEY, EMAIL_FROM). Use this on hosts that block outgoing SMTP (Render's free plan does).
  smtp     any SMTP server (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_SECURITY, EMAIL_FROM).
  memory   messages are kept in `outbox` (tests).

Only the Python standard library is used. Secrets (API key, SMTP password) are never written to the logs.
"""
import json
import logging
import smtplib
import ssl
import urllib.error
import urllib.request
from email.message import EmailMessage
from typing import List, NamedTuple

from backend.app.core.config import settings

logger = logging.getLogger(__name__)

BACKENDS = ("console", "memory", "resend", "smtp")
RESEND_URL = "https://api.resend.com/emails"


class Email(NamedTuple):
    to: str
    subject: str
    body: str


outbox: List[Email] = []  # EMAIL_BACKEND=memory only


class EmailNotConfigured(RuntimeError):
    pass


def config_problems() -> List[str]:
    """What is missing for the chosen EMAIL_BACKEND (empty list = ready). Checked at startup and before every send."""
    b = settings.EMAIL_BACKEND
    if b not in BACKENDS:
        return [f"EMAIL_BACKEND={b!r} is not one of {', '.join(BACKENDS)}"]
    out = []
    if b in ("resend", "smtp") and not settings.EMAIL_FROM:
        out.append("EMAIL_FROM is empty")
    if b == "resend" and not settings.RESEND_API_KEY:
        out.append("RESEND_API_KEY is empty")
    if b == "smtp":
        if not settings.SMTP_HOST:
            out.append("SMTP_HOST is empty")
        if settings.SMTP_SECURITY not in ("starttls", "ssl", "none"):
            out.append("SMTP_SECURITY must be starttls, ssl or none")
        if bool(settings.SMTP_USER) != bool(settings.SMTP_PASSWORD):
            out.append("SMTP_USER and SMTP_PASSWORD must be set together")
    return out


def warn_if_not_ready() -> None:
    """One startup warning, so a missing email setup is seen when the server starts and not when a user is waiting."""
    problems = config_problems()
    if problems:
        logger.warning("Password reset emails will NOT be delivered: %s.", "; ".join(problems))
    elif settings.EMAIL_BACKEND == "console" and not settings.DEBUG:
        logger.warning("Password reset emails will NOT be delivered: EMAIL_BACKEND=console. Set EMAIL_BACKEND=resend or smtp.")
    if settings.REQUIRE_EMAIL_VERIFICATION in ("true", "1", "yes", "on") and (problems or (settings.EMAIL_BACKEND == "console" and not settings.DEBUG)):
        logger.warning("REQUIRE_EMAIL_VERIFICATION is on but emails cannot be delivered: new users will be locked out at the confirm-your-email screen.")
    if settings.EMAIL_BACKEND in ("resend", "smtp") and not settings.DEBUG and "localhost" in settings.FRONTEND_URL:
        logger.warning("FRONTEND_URL is %s: reset links in emails would point at localhost. Set it to your real site.", settings.FRONTEND_URL)


def _ssl_context() -> ssl.SSLContext:
    """Trusted certificates: certifi's list when installed (some Python installs, e.g. python.org on macOS, ship none)."""
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


def _send_resend(msg: Email) -> None:
    payload = json.dumps({"from": settings.EMAIL_FROM, "to": [msg.to], "subject": msg.subject, "text": msg.body}).encode()
    req = urllib.request.Request(
        RESEND_URL,
        data=payload,
        method="POST",
        headers={
            "Authorization": f"Bearer {settings.RESEND_API_KEY}",
            "Content-Type": "application/json",
            "User-Agent": "conversational-ai-backend/1.0",  # Resend refuses requests without one
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=settings.EMAIL_TIMEOUT_SECONDS, context=_ssl_context()) as resp:
            if resp.status >= 300:
                raise RuntimeError(f"Resend answered HTTP {resp.status}")
    except urllib.error.HTTPError as e:
        detail = e.read(400).decode("utf-8", "replace")  # Resend explains itself here (unverified domain, bad key ...)
        raise RuntimeError(f"Resend answered HTTP {e.code}: {detail}") from None


def _send_smtp(msg: Email) -> None:
    m = EmailMessage()
    m["From"] = settings.EMAIL_FROM
    m["To"] = msg.to
    m["Subject"] = msg.subject
    m.set_content(msg.body)
    host, port, timeout = settings.SMTP_HOST, settings.SMTP_PORT, settings.EMAIL_TIMEOUT_SECONDS
    ctx = _ssl_context()
    if settings.SMTP_SECURITY == "ssl":
        server = smtplib.SMTP_SSL(host, port, timeout=timeout, context=ctx)
    else:
        server = smtplib.SMTP(host, port, timeout=timeout)
    with server:
        if settings.SMTP_SECURITY == "starttls":
            server.starttls(context=ctx)
        if settings.SMTP_USER:
            server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
        server.send_message(m)


def send_email(to: str, subject: str, body: str) -> None:
    """Deliver one plain-text email. Raises when the provider refuses or is not configured; callers log it."""
    msg = Email(to, subject, body)
    b = settings.EMAIL_BACKEND
    if b == "memory":
        outbox.append(msg)
    elif b in ("resend", "smtp"):
        problems = config_problems()
        if problems:
            raise EmailNotConfigured("; ".join(problems))
        (_send_resend if b == "resend" else _send_smtp)(msg)
    elif b == "console" and settings.DEBUG:
        bar = "=" * 70
        print(f"\n{bar}\n[email not sent: EMAIL_BACKEND=console]\nTo: {to}\nSubject: {subject}\n\n{body}\n{bar}\n", flush=True)
    else:
        logger.warning("An email to a user was not sent: no email service is configured (EMAIL_BACKEND=%s).", b)
