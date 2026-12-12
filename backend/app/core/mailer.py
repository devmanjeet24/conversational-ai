"""Sends the emails the app needs (for now: the password reset link).

EMAIL_BACKEND=console (default): nothing leaves this computer. With DEBUG on, the whole message, link included, is printed in
the server console so you can click it while developing. With DEBUG off the link is NOT printed (it would hand over the account
to anyone who can read the logs); only a warning says that no email service is configured.
EMAIL_BACKEND=memory: messages are kept in `outbox` (tests).

To send real email, add a branch to send_email() for your provider (SMTP, Resend, SendGrid ...).
"""
import logging
from typing import List, NamedTuple

from backend.app.core.config import settings

logger = logging.getLogger(__name__)


class Email(NamedTuple):
    to: str
    subject: str
    body: str


outbox: List[Email] = []  # EMAIL_BACKEND=memory only


def send_email(to: str, subject: str, body: str) -> None:
    if settings.EMAIL_BACKEND == "memory":
        outbox.append(Email(to, subject, body))
    elif settings.DEBUG:
        bar = "=" * 70
        print(f"\n{bar}\n[email not sent: EMAIL_BACKEND=console]\nTo: {to}\nSubject: {subject}\n\n{body}\n{bar}\n", flush=True)
    else:
        logger.warning("An email to a user was not sent: no email service is configured (EMAIL_BACKEND=%s).", settings.EMAIL_BACKEND)
