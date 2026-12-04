import logging
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.core.database import get_db
from backend.app.core.security import (
    create_access_token, get_current_user, hash_password, verify_password
)
from backend.app.models.db_models import User
from backend.app.models.schemas import (
    GoogleLoginRequest, LoginRequest, RegisterRequest, TokenResponse, UserResponse
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/auth", tags=["Auth"])


def _user_response(user: User) -> UserResponse:
    return UserResponse(
        id=user.id,
        email=user.email,
        name=user.name or "",
        avatar_url=user.avatar_url,
        has_password=bool(user.password_hash),
        has_google=bool(user.google_sub),
    )

def _token_response(user: User) -> TokenResponse:
    return TokenResponse(access_token=create_access_token(user.id), user=_user_response(user))


# Register: creates an email + password account and logs the user in
@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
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
    db.commit()
    db.refresh(user)
    return _token_response(user)


# Login: verifies email + password and returns a JWT access token
@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(payload.password, user.password_hash):
        # Same message for unknown email and wrong password (does not reveal which emails exist)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password.",
        )
    return _token_response(user)


# Google Sign-In / Sign-Up: verifies the Google ID token, then creates or links the account
@router.post("/google", response_model=TokenResponse)
def google_login(payload: GoogleLoginRequest, db: Session = Depends(get_db)):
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
            if not user.avatar_url:
                user.avatar_url = info.get("picture")
        else:
            user = User(
                email=email,
                name=info.get("name") or email.split("@")[0],
                google_sub=google_sub,
                avatar_url=info.get("picture"),
            )
            db.add(user)
        db.commit()
        db.refresh(user)

    return _token_response(user)


# Me: returns the currently logged-in user (used by the frontend to restore a session)
@router.get("/me", response_model=UserResponse)
def me(user: User = Depends(get_current_user)):
    return _user_response(user)
