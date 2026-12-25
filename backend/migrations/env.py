"""Tells Alembic which database to work on and what the models look like.

Two callers: the command line (the database named in DATABASE_URL), and the app itself on SQLite (core/database.py passes its own
connection). On the command line there is NO fallback to SQLite: a wrong address must fail, never quietly work on another database.
"""
from alembic import context
from sqlalchemy import create_engine, pool

from backend.app.core.config import settings
from backend.app.core.database import Base
from backend.app.models import db_models  # noqa: F401  (registers the tables on Base)


def _url() -> str:
    url = settings.DATABASE_URL
    return url.replace("postgresql://", "postgresql+psycopg2://", 1) if url.startswith("postgresql://") else url


def _run(connection) -> None:
    sqlite = connection.dialect.name == "sqlite"
    if sqlite:
        connection.exec_driver_sql("BEGIN")  # Python's sqlite3 opens no transaction for CREATE / DROP by itself
    context.configure(connection=connection, target_metadata=Base.metadata, compare_type=True,
                      transactional_ddl=True,  # all or nothing: a migration that fails leaves the schema as it was
                      render_as_batch=sqlite)  # SQLite cannot alter a column in place
    with context.begin_transaction():
        context.run_migrations()
    if sqlite and context.config.attributes.get("connection") is None:
        connection.commit()


def _main() -> None:
    given = context.config.attributes.get("connection")
    if given is not None:
        _run(given)
        return
    if context.is_offline_mode():  # --sql: print the statements, touch nothing
        context.configure(url=_url(), target_metadata=Base.metadata, literal_binds=True, dialect_opts={"paramstyle": "named"})
        with context.begin_transaction():
            context.run_migrations()
        return
    engine = create_engine(_url(), poolclass=pool.NullPool)
    context.config.print_stdout("Database: %s, host %s, name %s", engine.dialect.name, engine.url.host or "-", engine.url.database)
    with engine.connect() as connection:
        _run(connection)


_main()
