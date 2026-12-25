import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends, status
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from sqlalchemy import text

from backend.app.core.config import settings
from backend.app.core.database import init_db, SessionLocal, get_db
from backend.app.core.security import get_verified_user
from backend.app.routers.personas import seed_default_personas
from backend.app.routers import (
    auth_router,
    conversations_router,
    messages_router,
    memory_router,
    personas_router,
    search_router,
    usage_router,
    attachments_router,
    shared_router,
    user_memory_router,
    documents_router
)

# Configure logging
logging.basicConfig(
    level=logging.INFO if not settings.DEBUG else logging.DEBUG,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)
logger = logging.getLogger("conversational_ai")

# Application Lifespan: Handles database initialization and default persona seeding on startup
@asynccontextmanager
async def lifespan(app: FastAPI):
    from backend.app.core.mailer import warn_if_not_ready
    warn_if_not_ready()
    logger.info("Initializing database schema...")
    init_db()

    # Documents left "processing" by a server that stopped can never finish
    from backend.app.core import database as _database
    if _database.vector_ready:
        from backend.app.core.knowledge import fail_interrupted
        n = fail_interrupted()
        if n:
            logger.info("%d unfinished document(s) marked as failed after the restart.", n)

    # Pre-seed default personas on initial startup
    db = SessionLocal()
    try:
        seed_default_personas(db)
    finally:
        db.close()

    logger.info("Conversational AI backend started successfully.")
    yield
    logger.info("Conversational AI backend shutting down.")

# FastAPI Application Factory: Instantiates app with metadata, lifespan, and CORS middleware
app = FastAPI(
    title="Conversational AI with Memory & Chains",
    description=(
        "Comprehensive backend API demonstrating multi-paradigm memory architectures "
        "(Buffer, Summary, Entity, Knowledge Graph, Hybrid), a hand-written sequential pipeline in plain Python "
        "(LangChain is used only for message types and the model wrappers), "
        "Smart Middle-Truncation within a 4,000-token budget, document search (RAG), tool calling, and Dual-LLM orchestration."
    ),
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan
)

if "*" in settings.CORS_ORIGINS and not settings.DEBUG:
    logger.warning("CORS_ORIGINS is '*': every website may call this API. Set it to your frontend URL.")

# CORS Configuration: Enables secure cross-origin requests for the React frontend application
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    # The website logs in with an httpOnly cookie, which the browser only sends cross-origin when credentials are allowed and the
    # origin is named explicitly (never with "*")
    allow_credentials="*" not in settings.CORS_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Router Registration: Registers auth + all 4 core API routers
app.include_router(auth_router)
app.include_router(shared_router)  # public on purpose: whoever has a share link can read that one chat
# Everything except sign-in and account routes needs a verified email, where the server asks for one
_verified = [Depends(get_verified_user)]
app.include_router(conversations_router, dependencies=_verified)
app.include_router(messages_router, dependencies=_verified)
app.include_router(memory_router, dependencies=_verified)
app.include_router(personas_router, dependencies=_verified)
app.include_router(search_router, dependencies=_verified)
app.include_router(usage_router, dependencies=_verified)
app.include_router(attachments_router, dependencies=_verified)
app.include_router(user_memory_router, dependencies=_verified)
app.include_router(documents_router, dependencies=_verified)

# Root Endpoint: Returns high-level API metadata, documentation URLs, and supported memory strategies
@app.get("/", tags=["System"])
def root_endpoint():
    return {
        "title": "Conversational AI Platform API",
        "version": "1.0.0",
        "docs": "/docs",
        "health": "/health",
        "supported_memory_techniques": [
            "buffer",
            "summary",
            "entity",
            "kg",
            "hybrid"
        ],
        "models": {
            "primary_chat": settings.GEMINI_MODEL,
            "utility_extraction": settings.GROQ_MODEL
        },
        "token_budget": {
            "total_budget": settings.TOTAL_TOKEN_BUDGET,
            "system_prompt": settings.SYSTEM_PROMPT_BUDGET,
            "memory_context": settings.MEMORY_BUDGET,
            "recent_messages": settings.RECENT_MESSAGES_BUDGET,
            "generation_reservation": settings.GENERATION_BUDGET
        }
    }

# Health Check: Validates live database connectivity and reports operational status of core engines
# 200 when the database answers, 503 when it does not (so a load balancer or uptime monitor can tell). The body never carries
# the database error: it can name the host or user. Only the kind of error goes to the log.
@app.get("/health", tags=["System"])
def health_check(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
        db_ok = True
    except Exception as e:
        logger.error(f"Health check database ping failed: {type(e).__name__}")
        db_ok = False

    body = {
        "status": "online" if db_ok else "degraded",
        "database": "healthy" if db_ok else "unavailable",
        "environment": "development" if settings.DEBUG else "production",
        "primary_model": settings.GEMINI_MODEL,
        "utility_model": settings.GROQ_MODEL
    }
    return JSONResponse(body, status_code=status.HTTP_200_OK if db_ok else status.HTTP_503_SERVICE_UNAVAILABLE)
