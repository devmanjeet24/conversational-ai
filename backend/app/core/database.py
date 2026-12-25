import logging
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base
from backend.app.core.config import settings

logger = logging.getLogger(__name__)

# Base Model from which all database tables will inherit
Base = declarative_base()

def get_engine():
    """
    Creates the database engine.
    Connects to PostgreSQL using psycopg2.
    If PostgreSQL server is not running locally, provides an automatic SQLite fallback
    so development and testing are never blocked.
    """
    db_url = settings.DATABASE_URL
    # An explicit SQLite URL (used by the automated tests) is honoured as it is
    if db_url.startswith("sqlite"):
        return create_engine(db_url, connect_args={"check_same_thread": False})
    try:
        # Normalize postgresql:// to postgresql+psycopg2:// for psycopg2 driver
        if db_url.startswith("postgresql://"):
            db_url = db_url.replace("postgresql://", "postgresql+psycopg2://", 1)
        if "postgresql" in db_url:
            # Create PostgreSQL engine with pool_pre_ping to verify connections
            engine = create_engine(
                db_url,
                pool_pre_ping=True,
                connect_args={"connect_timeout": 3}
            )
            # Verify the connection works
            with engine.connect() as conn:
                pass
            logger.info("Successfully connected to PostgreSQL database.")
            return engine
    except Exception as e:
        if not settings.DEBUG:
            # Production: never quietly switch to a throw-away local file. Fail loudly instead.
            logger.error(f"Could not connect to PostgreSQL: {e}")
            raise RuntimeError("Database is unreachable and DEBUG is off, so the SQLite fallback is disabled.") from e
        logger.warning(
            f"Could not connect to PostgreSQL: {e}. "
            "DEBUG is on, so falling back to a local SQLite database."
        )
    # Development-only fallback if PostgreSQL is offline
    fallback_url = "sqlite:///./conversational_ai.db"
    return create_engine(
        fallback_url,
        connect_args={"check_same_thread": False}
    )
# Engine & Session Local factory
engine = get_engine()
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

def get_db():
    """
    FastAPI dependency that yields a database session per request.
    Automatically closes the session when the request is completed.
    """
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

def init_db():
    """
    Creates all registered tables in the database if they do not exist.
    """
    # Imports will be registered here when models are defined
    from backend.app.models import db_models  # noqa
    ready = _prepare_vector_support()
    # Without pgvector the knowledge-base tables cannot be created (their column type does not exist); everything else still is
    skip = set() if ready else {"documents", "document_chunks"}
    Base.metadata.create_all(bind=engine, tables=[t for t in Base.metadata.sorted_tables if t.name not in skip])
    _add_missing_columns()
    if ready:
        _prepare_vector_index()
    logger.info("Database tables initialized.")


# Set at startup: can the knowledge base be used? (PostgreSQL with the pgvector extension, or SQLite for the tests)
vector_ready = False


def _prepare_vector_support() -> bool:
    """Turn pgvector on (CREATE EXTENSION IF NOT EXISTS: harmless when it is already on). SQLite needs nothing.
    Never raises: if the extension cannot be made, the rest of the app works and only the knowledge base is off."""
    global vector_ready
    from sqlalchemy import text
    if engine.dialect.name != "postgresql":
        vector_ready = True
        return True
    try:
        with engine.begin() as conn:
            conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        vector_ready = True
    except Exception as e:
        vector_ready = False
        logger.error("pgvector could not be enabled, so the knowledge base is switched off: %s", type(e).__name__)
    return vector_ready


def _prepare_vector_index() -> None:
    """On PostgreSQL: check the stored vector size equals EMBED_DIM and add the HNSW (fast nearest-neighbour) index."""
    global vector_ready
    from sqlalchemy import text
    if engine.dialect.name != "postgresql":
        return
    try:
        with engine.begin() as conn:
            size = conn.execute(text(
                "SELECT atttypmod FROM pg_attribute WHERE attrelid = 'document_chunks'::regclass AND attname = 'embedding'"
            )).scalar()
        if size is not None and size != settings.EMBED_DIM:
            vector_ready = False
            logger.error("The knowledge base stores %s-number vectors but EMBED_DIM is %s: it is switched off until they match.", size, settings.EMBED_DIM)
            return
        with engine.begin() as conn:
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_chunks_embedding_hnsw ON document_chunks USING hnsw (embedding vector_cosine_ops)"))
    except Exception as e:  # without the index a search is still correct (exact), only slower on very large tables
        logger.warning("Could not prepare the vector index: %s", type(e).__name__)


# Columns added after the first release. create_all() does not alter existing tables,
# so any of these missing from an already-created table are added here at startup.
# (table, column, type, indexed). Big text columns must not be indexed.
_ADDED_COLUMNS = [
    ("conversations", "user_id", "VARCHAR(36)", True),
    ("entities", "user_id", "VARCHAR(36)", True),
    ("personas", "owner_id", "VARCHAR(36)", True),
    ("users", "avatar_data", "TEXT", False),
    ("users", "token_version", "INTEGER NOT NULL DEFAULT 0", False),
    ("users", "email_verified_at", "TIMESTAMP WITH TIME ZONE", False),
    ("messages", "feedback", "VARCHAR(4)", False),
    ("messages", "sources", "JSON", False),
    ("messages", "tools", "JSON", False),
    ("documents", "content_hash", "VARCHAR(64)", False),
    ("conversations", "share_token", "VARCHAR(64)", True),
    ("conversations", "shared_at", "TIMESTAMP WITH TIME ZONE", False),
]

def _add_missing_columns():
    from sqlalchemy import inspect, text
    inspector = inspect(engine)
    for table, column, col_type, indexed in _ADDED_COLUMNS:
        if table not in inspector.get_table_names():
            continue
        existing = {c["name"] for c in inspector.get_columns(table)}
        if column in existing:
            continue
        with engine.begin() as conn:
            conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {col_type}"))
            if indexed:
                conn.execute(text(f"CREATE INDEX IF NOT EXISTS ix_{table}_{column} ON {table} ({column})"))
        logger.info(f"Added missing column {table}.{column}")
        if (table, column) == ("users", "email_verified_at"):
            # Everyone who signed up before verification existed counts as verified, so nobody is locked out by an upgrade
            with engine.begin() as conn:
                conn.execute(text("UPDATE users SET email_verified_at = created_at"))
