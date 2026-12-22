import hashlib
import logging
import re
import secrets
import threading
from datetime import datetime, timedelta, timezone
from fastapi.security import HTTPAuthorizationCredentials
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response, status
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.app.core import database
from backend.app.core.config import settings
from backend.app.core.database import SessionLocal, get_db
from backend.app.core.mailer import send_email
from backend.app.core.rate_limit import (
    client_ip, forgot_limiter, login_limiter, register_limiter, resend_limiter, reset_limiter, verify_limiter
)
from backend.app.core.security import (
    clear_session_cookie, create_access_token, email_verification_required, get_current_user, hash_password, needs_verification,
    bearer_scheme, decode_access_claims, set_session_cookie, verify_password
)
from backend.app.models.db_models import (
    AuthToken, Attachment, Document, DocumentChunk, UsageEvent, Conversation, ConversationSummary, Entity, EntityHistory, KGTriple, Message, Persona, User, UserFact
)
from backend.app.models.schemas import (
    AvatarRequest, ForgotPasswordRequest, GoogleLoginRequest, LoginRequest, NoticeResponse, RegisterRequest,
    ResetPasswordRequest, TokenResponse, UpdateProfileRequest, UserResponse, VerifyEmailRequest
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/auth", tags=["Auth"])


def _user_response(user: User) -> UserResponse:
    return UserResponse(
        id=user.id,
        email=user.email,
        name=user.name or "",
        avatar_url=user.avatar_data or user.avatar_url,
        has_password=bool(user.password_hash),
        has_google=bool(user.google_sub),
        email_verified=user.email_verified_at is not None,
        needs_verification=needs_verification(user),
    )

def _token_response(user: User, response: Response) -> TokenResponse:
    set_session_cookie(response, user)  # the website relies on this httpOnly cookie; the token in the body is for API clients
    return TokenResponse(access_token=create_access_token(user.id, user.token_version or 0), user=_user_response(user))


# Register: creates an email + password account and logs the user in
@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, request: Request, response: Response, background: BackgroundTasks, db: Session = Depends(get_db)):
    if settings.REGISTER_RATE_LIMIT > 0:
        ip_key = f"register:{client_ip(request)}"
        register_limiter.check(ip_key)
        register_limiter.fail(ip_key)  # every sign-up counts, so one address cannot mass-create accounts
    email = payload.email.strip().lower()
    existing = db.query(User).filter(User.email == email).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists. Please log in.",
        )

    user = User(
        email=email,
        name=payload.name.strip() or email.split("@")[0],
        password_hash=hash_password(payload.password),
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        # Two sign-ups with the same email at the same moment (a double click): both passed the check above, one lost the race
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists. Please log in.",
        )
    db.refresh(user)
    if email_verification_required():
        background.add_task(_issue_verify_link, user.id)  # after the answer is sent, so a slow mail server never slows sign-up
    return _token_response(user, response)


# Login: verifies email + password and returns a JWT access token
@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    key = f"login:{client_ip(request)}:{email}"
    login_limiter.check(key)  # 429 once too many wrong passwords were tried for this email from this address
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(payload.password, user.password_hash):
        login_limiter.fail(key)
        # Same message for unknown email and wrong password (does not reveal which emails exist)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password.",
        )
    login_limiter.reset(key)
    return _token_response(user, response)


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()

def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)  # SQLite hands back naive datetimes


FORGOT_REPLY = "If an account exists for that email, we have sent a link to reset the password. It works for {minutes} minutes."


_issue_lock = threading.Lock()  # background jobs run in parallel; one at a time keeps "only the newest link works" true


def _issue_reset_link(email: str) -> None:
    """Background job of /forgot-password: for a registered email, cancel older links, store a new one (hash only) and send it."""
    try:
        with _issue_lock, SessionLocal() as db:
            user = db.query(User).filter(User.email == email).first()
            if not user:
                return
            now = datetime.now(timezone.utc)
            # Only the newest link works: older unused ones are cancelled
            db.query(AuthToken).filter(
                AuthToken.user_id == user.id, AuthToken.purpose == "reset", AuthToken.used_at.is_(None)
            ).update({AuthToken.used_at: now}, synchronize_session=False)
            token = secrets.token_urlsafe(32)
            db.add(AuthToken(
                user_id=user.id, purpose="reset", token_hash=_hash_token(token),
                expires_at=now + timedelta(minutes=settings.RESET_TOKEN_MINUTES),
            ))
            db.commit()
            to, name = user.email, user.name
    except Exception:
        logger.exception("Could not create the password reset link")
        return
    _send_reset_email(to, name, f"{settings.FRONTEND_URL}/reset-password?token={token}")


def _send_reset_email(to: str, name: str, link: str) -> None:
    try:
        send_email(
            to,
            "Reset your password",
            f"Hi {name or 'there'},\n\nSomeone asked to reset the password of this account. If it was you, open this link "
            f"(valid for {settings.RESET_TOKEN_MINUTES} minutes, works once):\n\n"
            f"{link}\n\nIf it was not you, ignore this email: nothing changes.",
        )
    except Exception:
        logger.exception("Could not send the password reset email")  # the user is told the same thing either way


# Forgot password: emails a one-time link. The answer is the same whether or not the email has an account (nobody can use this
# to find out who is registered).
@router.post("/forgot-password", response_model=NoticeResponse)
def forgot_password(payload: ForgotPasswordRequest, request: Request, background: BackgroundTasks):
    email = payload.email.strip().lower()
    if settings.FORGOT_RATE_LIMIT > 0:
        # Per address (one visitor cannot spam) and per email (many addresses cannot flood one inbox). Every request counts,
        # known account or not, so the limit tells nobody who is registered.
        for key in (f"forgot:{client_ip(request)}", f"forgot-email:{email}"):
            forgot_limiter.check(key)
        for key in (f"forgot:{client_ip(request)}", f"forgot-email:{email}"):
            forgot_limiter.fail(key)
    # Everything that differs between a known and an unknown email (database work, the email itself) happens after the answer is
    # sent. Otherwise a known account would answer slower, and that difference shows who is registered.
    background.add_task(_issue_reset_link, email)
    return NoticeResponse(message=FORGOT_REPLY.format(minutes=settings.RESET_TOKEN_MINUTES))


# Reset password: swaps the password for a valid link token, then signs out every session opened before.
@router.post("/reset-password", response_model=NoticeResponse)
def reset_password(payload: ResetPasswordRequest, request: Request, db: Session = Depends(get_db)):
    key = f"reset:{client_ip(request)}"
    reset_limiter.check(key)
    now = datetime.now(timezone.utc)
    row = db.query(AuthToken).filter(
        AuthToken.token_hash == _hash_token(payload.token.strip()), AuthToken.purpose == "reset"
    ).first()
    user = db.query(User).filter(User.id == row.user_id).first() if row else None
    if not row or not user or row.used_at is not None or _aware(row.expires_at) <= now:
        reset_limiter.fail(key)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This reset link is invalid or has expired. Please ask for a new one.",
        )
    user.password_hash = hash_password(payload.password)
    user.token_version = (user.token_version or 0) + 1
    if user.email_verified_at is None:
        user.email_verified_at = now  # the link went to this inbox, so the owner is proven
    db.query(AuthToken).filter(
        AuthToken.user_id == user.id, AuthToken.purpose == "reset", AuthToken.used_at.is_(None)
    ).update({AuthToken.used_at: now}, synchronize_session=False)
    db.commit()
    return NoticeResponse(message="Your password was changed. Log in with the new password.")


_verify_lock = threading.Lock()


def _issue_verify_link(user_id: str) -> None:
    """Background job: cancel older unused verification links of this account, store a new one (hash only) and email it."""
    try:
        with _verify_lock, SessionLocal() as db:
            user = db.query(User).filter(User.id == user_id).first()
            if not user or user.email_verified_at is not None:
                return
            now = datetime.now(timezone.utc)
            db.query(AuthToken).filter(
                AuthToken.user_id == user.id, AuthToken.purpose == "verify", AuthToken.used_at.is_(None)
            ).update({AuthToken.used_at: now}, synchronize_session=False)
            token = secrets.token_urlsafe(32)
            db.add(AuthToken(
                user_id=user.id, purpose="verify", token_hash=_hash_token(token),
                expires_at=now + timedelta(hours=settings.VERIFY_TOKEN_HOURS),
            ))
            db.commit()
            to, name = user.email, user.name
    except Exception:
        logger.exception("Could not create the email verification link")
        return
    try:
        send_email(
            to,
            "Confirm your email",
            f"Hi {name or 'there'},\n\nPlease confirm that this is your email address. Open this link "
            f"(valid for {settings.VERIFY_TOKEN_HOURS} hours, works once):\n\n"
            f"{settings.FRONTEND_URL}/verify-email?token={token}\n\nIf you did not create an account, ignore this email.",
        )
    except Exception:
        logger.exception("Could not send the email verification email")


# Verify email: the link from the email. Needs no login, because people often open it on another device.
@router.post("/verify-email", response_model=NoticeResponse)
def verify_email(payload: VerifyEmailRequest, request: Request, db: Session = Depends(get_db)):
    key = f"verify:{client_ip(request)}"
    verify_limiter.check(key)
    now = datetime.now(timezone.utc)
    row = db.query(AuthToken).filter(
        AuthToken.token_hash == _hash_token(payload.token.strip()), AuthToken.purpose == "verify"
    ).first()
    user = db.query(User).filter(User.id == row.user_id).first() if row else None
    if user and user.email_verified_at is not None:
        return NoticeResponse(message="Your email is already confirmed.")  # a second click, or confirmed another way
    if not row or not user or row.used_at is not None or _aware(row.expires_at) <= now:
        verify_limiter.fail(key)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This confirmation link is invalid or has expired. Log in and ask for a new one.",
        )
    user.email_verified_at = now
    db.query(AuthToken).filter(
        AuthToken.user_id == user.id, AuthToken.purpose == "verify", AuthToken.used_at.is_(None)
    ).update({AuthToken.used_at: now}, synchronize_session=False)
    db.commit()
    return NoticeResponse(message="Your email is confirmed.")


# Resend: a new confirmation email for the logged-in, not yet verified account
@router.post("/resend-verification", response_model=NoticeResponse)
def resend_verification(background: BackgroundTasks, user: User = Depends(get_current_user)):
    if user.email_verified_at is not None:
        return NoticeResponse(message="Your email is already confirmed.")
    if settings.VERIFY_RESEND_LIMIT > 0:
        key = f"resend:{user.id}"
        resend_limiter.check(key)
        resend_limiter.fail(key)  # every request counts
    background.add_task(_issue_verify_link, user.id)
    return NoticeResponse(message="We sent a new link. It works for {h} hours; older links stop working.".format(h=settings.VERIFY_TOKEN_HOURS))


# Google Sign-In / Sign-Up: verifies the Google ID token, then creates or links the account
@router.post("/google", response_model=TokenResponse)
def google_login(payload: GoogleLoginRequest, response: Response, db: Session = Depends(get_db)):
    if not settings.GOOGLE_CLIENT_ID:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google Sign-In is not configured on the server (GOOGLE_CLIENT_ID missing).",
        )

    try:
        from google.auth.transport import requests as google_requests
        from google.oauth2 import id_token
        info = id_token.verify_oauth2_token(
            payload.credential, google_requests.Request(), settings.GOOGLE_CLIENT_ID
        )
    except ValueError as e:
        logger.warning(f"Google token verification failed: {e}")
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Google token.")

    if not info.get("email") or not info.get("email_verified"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your Google account email is not verified.",
        )

    google_sub = info["sub"]
    email = info["email"].strip().lower()

    user = db.query(User).filter(User.google_sub == google_sub).first()
    if not user:
        # Same email already registered with a password -> link the Google account to it
        user = db.query(User).filter(User.email == email).first()
        if user:
            user.google_sub = google_sub
            if user.email_verified_at is None:
                user.email_verified_at = datetime.now(timezone.utc)  # Google has proven the address
            if not user.avatar_url:
                user.avatar_url = info.get("picture")
        else:
            user = User(
                email=email,
                name=info.get("name") or email.split("@")[0],
                google_sub=google_sub,
                avatar_url=info.get("picture"),
                email_verified_at=datetime.now(timezone.utc),
            )
            db.add(user)
        db.commit()
        db.refresh(user)

    return _token_response(user, response)


# Session: trades a valid token (sent in the Authorization header) for the login cookie. Used once by a browser that still holds
# the token from an older version of the website in localStorage; after this the website keeps no token at all.
@router.post("/session", response_model=UserResponse)
def start_session(response: Response, credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme), db: Session = Depends(get_db)):
    claims = decode_access_claims(credentials.credentials) if credentials else None
    user = db.query(User).filter(User.id == claims["sub"]).first() if claims and claims.get("sub") else None
    if not user or claims.get("tv", 0) != (user.token_version or 0):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated. Please log in.", headers={"WWW-Authenticate": "Bearer"})
    set_session_cookie(response, user)
    return _user_response(user)


# Logout: removes the login cookie (the page's JavaScript cannot, because the cookie is httpOnly). Needs no login: logging out twice is fine.
@router.post("/logout", response_model=NoticeResponse)
def logout(response: Response):
    clear_session_cookie(response)
    return NoticeResponse(message="Signed out.")


# Me: returns the currently logged-in user (used by the frontend to restore a session)
@router.get("/me", response_model=UserResponse)
def me(user: User = Depends(get_current_user)):
    return _user_response(user)


# Update profile: the display name
@router.patch("/me", response_model=UserResponse)
def update_me(payload: UpdateProfileRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Name cannot be empty.")
    user.name = name
    db.commit()
    db.refresh(user)
    return _user_response(user)


_AVATAR_RE = re.compile(r"^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$")

# Upload a profile photo (already cropped by the browser)
@router.put("/me/avatar", response_model=UserResponse)
def set_avatar(payload: AvatarRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not _AVATAR_RE.match(payload.image):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="The photo must be a JPEG, PNG or WebP image.")
    user.avatar_data = payload.image
    db.commit()
    db.refresh(user)
    return _user_response(user)


# Remove the uploaded photo (a Google photo, if any, shows again)
@router.delete("/me/avatar", response_model=UserResponse)
def clear_avatar(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    user.avatar_data = None
    db.commit()
    db.refresh(user)
    return _user_response(user)


# Delete the account and everything it owns: chats (messages, entities, graph, summaries), the user's entities and custom personas.
# The caller must send ?confirm=DELETE so a stray request can never remove an account.
@router.delete("/me", status_code=status.HTTP_200_OK)
def delete_me(response: Response, confirm: str = "", user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if confirm != "DELETE":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Send confirm=DELETE to delete the account.")
    # Bulk deletes, children first (a handful of statements instead of loading and deleting every row one by one).
    # Written out explicitly so it does not depend on database-level cascades, which older databases may not have.
    chat_ids = select(Conversation.id).where(Conversation.user_id == user.id)
    entity_ids = select(Entity.id).where(or_(Entity.user_id == user.id, Entity.conversation_id.in_(chat_ids)))
    db.query(EntityHistory).filter(EntityHistory.entity_id.in_(entity_ids)).delete(synchronize_session=False)
    db.query(Entity).filter(or_(Entity.user_id == user.id, Entity.conversation_id.in_(chat_ids))).delete(synchronize_session=False)
    db.query(KGTriple).filter(KGTriple.conversation_id.in_(chat_ids)).delete(synchronize_session=False)
    db.query(ConversationSummary).filter(ConversationSummary.conversation_id.in_(chat_ids)).delete(synchronize_session=False)
    db.query(UserFact).filter(UserFact.user_id == user.id).delete(synchronize_session=False)
    if database.vector_ready:  # the knowledge-base tables exist only where pgvector is on
        db.query(DocumentChunk).filter(DocumentChunk.user_id == user.id).delete(synchronize_session=False)  # pieces first, then documents
        db.query(Document).filter(Document.user_id == user.id).delete(synchronize_session=False)
    db.query(Attachment).filter(Attachment.user_id == user.id).delete(synchronize_session=False)
    db.query(Message).filter(Message.conversation_id.in_(chat_ids)).delete(synchronize_session=False)
    db.query(Conversation).filter(Conversation.user_id == user.id).delete(synchronize_session=False)
    db.query(Persona).filter(Persona.owner_id == user.id).delete(synchronize_session=False)
    db.query(AuthToken).filter(AuthToken.user_id == user.id).delete(synchronize_session=False)
    db.query(UsageEvent).filter(UsageEvent.user_id == user.id).delete(synchronize_session=False)
    db.query(User).filter(User.id == user.id).delete(synchronize_session=False)
    db.commit()
    clear_session_cookie(response)
    return {"status": "deleted"}
