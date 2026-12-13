import logging
from datetime import datetime, timedelta, timezone
from typing import Optional

import bcrypt
import jwt
from fastapi import Depends, HTTPException, Path, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.core.database import get_db
from backend.app.models.db_models import Conversation, User

logger = logging.getLogger(__name__)

# Bearer token scheme (Authorization: Bearer <token>). auto_error=False so we return our own 401.
bearer_scheme = HTTPBearer(auto_error=False)

# Dev fallback: if JWT_SECRET_KEY is not set, use a per-process random key (logins reset on restart).
if not settings.JWT_SECRET_KEY:
    import secrets
    _SECRET = secrets.token_urlsafe(48)
    logger.warning("JWT_SECRET_KEY is not set. Using a temporary random key; all logins reset on restart.")
else:
    _SECRET = settings.JWT_SECRET_KEY


# Password Hashing: bcrypt (passwords over 72 bytes are truncated by bcrypt itself)
def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8")[:72], bcrypt.gensalt()).decode("utf-8")

def verify_password(password: str, password_hash: Optional[str]) -> bool:
    if not password_hash:
        return False
    try:
        return bcrypt.checkpw(password.encode("utf-8")[:72], password_hash.encode("utf-8"))
    except ValueError:
        return False


# JWT: signed access token carrying the user id in the "sub" claim
def create_access_token(user_id: str, token_version: int = 0) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "tv": token_version,
        "iat": now,
        "exp": now + timedelta(minutes=settings.JWT_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, _SECRET, algorithm=settings.JWT_ALGORITHM)

def decode_access_claims(token: str) -> Optional[dict]:
    try:
        return jwt.decode(token, _SECRET, algorithms=[settings.JWT_ALGORITHM])
    except jwt.PyJWTError:
        return None

def decode_access_token(token: str) -> Optional[str]:
    claims = decode_access_claims(token)
    return claims.get("sub") if claims else None


# ---- the login cookie ----
SESSION_COOKIE = "cai_session"
CSRF_HEADER = "x-requested-with"  # a browser will not add this to a request sent from another website's form or link
_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def _cookie_secure() -> bool:
    mode = settings.COOKIE_SECURE
    if mode in ("true", "1", "yes", "on"):
        return True
    if mode in ("false", "0", "no", "off"):
        return False
    return not settings.DEBUG or settings.COOKIE_SAMESITE == "none"  # auto


def set_session_cookie(response: Response, user: User) -> None:
    samesite = settings.COOKIE_SAMESITE if settings.COOKIE_SAMESITE in ("lax", "strict", "none") else "lax"
    response.set_cookie(
        SESSION_COOKIE,
        create_access_token(user.id, user.token_version or 0),
        max_age=settings.JWT_EXPIRE_MINUTES * 60,
        httponly=True,
        secure=_cookie_secure(),
        samesite=samesite,
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    samesite = settings.COOKIE_SAMESITE if settings.COOKIE_SAMESITE in ("lax", "strict", "none") else "lax"
    response.delete_cookie(SESSION_COOKIE, path="/", httponly=True, secure=_cookie_secure(), samesite=samesite)


# Dependency: resolves the logged-in user from the Authorization header (API clients) or the login cookie (the website), or raises 401
def get_current_user(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Not authenticated. Please log in.",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if credentials:
        raw = credentials.credentials  # a header cannot be sent by another website, so no CSRF check is needed
    else:
        raw = request.cookies.get(SESSION_COOKIE)
        if not raw:
            raise unauthorized
        # Cookie login: the browser attaches it to ANY request to us, including ones started by another website.
        # Changing something therefore needs a header that only our own page (or an origin CORS allows) can add.
        if request.method not in _SAFE_METHODS and request.headers.get(CSRF_HEADER) != "cai":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Missing request header.")
    claims = decode_access_claims(raw)
    if not claims or not claims.get("sub"):
        raise unauthorized
    user = db.query(User).filter(User.id == claims["sub"]).first()
    # A token from before the last password reset no longer works (tokens without the claim count as version 0)
    if not user or claims.get("tv", 0) != (user.token_version or 0):
        raise unauthorized
    return user


def email_verification_required() -> bool:
    """Does this server make people verify their email? (REQUIRE_EMAIL_VERIFICATION: true / false / auto)"""
    mode = settings.REQUIRE_EMAIL_VERIFICATION
    if mode in ("true", "1", "yes", "on"):
        return True
    if mode in ("false", "0", "no", "off"):
        return False
    from backend.app.core import mailer  # auto: only when a real email service is ready to deliver the link
    return settings.EMAIL_BACKEND in ("resend", "smtp") and not mailer.config_problems()


def needs_verification(user: User) -> bool:
    return email_verification_required() and user.email_verified_at is None


# Dependency for everything except the sign-in and account routes: the user must be logged in AND, where the server asks for it,
# have verified their email
def get_verified_user(user: User = Depends(get_current_user)) -> User:
    if needs_verification(user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Please confirm your email address first. We sent you a link.",
        )
    return user


# Dependency: ensures the {conversation_id} in the URL belongs to the logged-in user (404 otherwise,
# so other users' conversation ids are never revealed)
def require_conversation_access(
    conversation_id: str = Path(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Conversation:
    conv = db.query(Conversation).filter(
        Conversation.id == conversation_id,
        Conversation.user_id == user.id,
    ).first()
    if not conv:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Conversation '{conversation_id}' not found.",
        )
    return conv
