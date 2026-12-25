import logging
from pathlib import Path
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

ALEMBIC_INI = Path(__file__).resolve().parents[2] / "alembic.ini"
UPGRADE_COMMAND = "alembic -c backend/alembic.ini upgrade head"


def init_db():
    """Makes sure the schema is the one this code was written for. Migrations (backend/migrations) are the only thing that changes it.

    SQLite (tests, local files): they run by themselves.
    PostgreSQL: the server never changes the schema. It checks the version and refuses to start when it does not match, because
    code running on an older schema fails later, in the middle of somebody's request.
    """
    from alembic import command
    if engine.dialect.name == "sqlite":
        with engine.connect() as conn:
            if _current_revision(conn) is None and _has_tables(conn):
                raise RuntimeError(
                    f"The SQLite file {engine.url.database} is from before migrations existed. Move it away to start with an empty one."
                )
        with engine.begin() as conn:
            config = _alembic_config()
            config.attributes["connection"] = conn  # see migrations/env.py
            command.upgrade(config, "head")
    else:
        problem = schema_problem(engine)
        if problem:
            logger.error(problem)
            raise RuntimeError(problem)
    _check_vector_support()
    logger.info("Database schema is up to date.")


def _alembic_config():
    from alembic.config import Config
    return Config(str(ALEMBIC_INI))


def _current_revision(conn):
    from alembic.runtime.migration import MigrationContext
    return MigrationContext.configure(conn).get_current_revision()


def _has_tables(conn) -> bool:
    from sqlalchemy import inspect
    return inspect(conn).has_table("users")


def schema_problem(on_engine):
    """None when the database is at the newest migration, else one sentence that says what to do. Only reads."""
    from alembic.script import ScriptDirectory
    scripts = ScriptDirectory.from_config(_alembic_config())
    head = scripts.get_current_head()
    with on_engine.connect() as conn:
        current = _current_revision(conn)
        has_tables = _has_tables(conn)
    if current == head:
        return None
    if current is None and has_tables:
        return (f"The database has tables but no migration version, so it is unknown if it fits this code. Compare it with the baseline "
                f"(backend/scripts/schema_compare.py) and stamp it, then run: {UPGRADE_COMMAND}")
    if current is None:
        return f"The database is empty. Run: {UPGRADE_COMMAND}"
    if current not in {r.revision for r in scripts.walk_revisions()}:
        return f"The database is at migration {current}, which this code does not know. Deploy the newer code."
    return f"The database is at migration {current} but this code needs {head}. Run: {UPGRADE_COMMAND}"


# Set at startup: can the knowledge base be used? (PostgreSQL with vectors of the configured size, or SQLite for the tests)
vector_ready = False


def _check_vector_support() -> bool:
    """On PostgreSQL: does the stored vector size equal EMBED_DIM? Only reads. Never raises: the rest of the app works without it."""
    global vector_ready
    from sqlalchemy import text
    vector_ready = False
    if engine.dialect.name != "postgresql":
        vector_ready = True
        return True
    try:
        with engine.connect() as conn:
            size = conn.execute(text(
                "SELECT atttypmod FROM pg_attribute WHERE attrelid = 'document_chunks'::regclass AND attname = 'embedding'"
            )).scalar()
        vector_ready = size == settings.EMBED_DIM
        if not vector_ready:
            logger.error("The knowledge base stores %s-number vectors but EMBED_DIM is %s: it is switched off until they match.", size, settings.EMBED_DIM)
    except Exception as e:
        logger.error("The knowledge base could not be checked, so it is switched off: %s", type(e).__name__)
    return vector_ready
