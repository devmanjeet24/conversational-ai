"""Database migrations: the schema they build, running them twice, going back, and what the server does at startup.

The SQLite half always runs. The PostgreSQL half (vector column, HNSW index, foreign keys as PostgreSQL sees them) needs a
throw-away server with pgvector on this machine:   TEST_PG_URL=postgresql://user@127.0.0.1:5544/postgres
It makes and drops its own databases there, and it refuses any address that is not this machine, so it can never reach a real one.
"""
import os
import uuid

import pytest
from alembic import command
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError

from backend.app.core import database
from backend.app.core.database import Base
from backend.app.models import db_models  # noqa: F401
from backend.scripts.schema_compare import differences, snapshot

PG = os.getenv("TEST_PG_URL", "")
USER = "INSERT INTO users (id, email, name, token_version, created_at) VALUES ('u1', 'a@example.com', 'A', 0, '2026-12-25 10:00:00')"


@pytest.fixture(params=["sqlite", "postgresql"])
def new_db(request, tmp_path):
    """new_db() -> an engine on a new, empty, throw-away database."""
    engines, names, admin = [], [], None
    if request.param == "postgresql":
        if not PG:
            pytest.skip("needs TEST_PG_URL (a throw-away local PostgreSQL with pgvector)")
        url = make_url(PG).set(drivername="postgresql+psycopg2")
        assert url.host in ("127.0.0.1", "localhost"), "TEST_PG_URL must be on this machine"
        admin = create_engine(url, isolation_level="AUTOCOMMIT")

    def make():
        if admin is None:
            engine = create_engine(f"sqlite:///{tmp_path}/{uuid.uuid4().hex}.db")
        else:
            names.append("mig_" + uuid.uuid4().hex[:12])
            with admin.connect() as c:
                c.execute(text(f"CREATE DATABASE {names[-1]}"))
            engine = create_engine(url.set(database=names[-1]))
        engines.append(engine)
        return engine

    yield make
    for e in engines:
        e.dispose()
    if admin is not None:
        with admin.connect() as c:
            for n in names:
                c.execute(text(f"DROP DATABASE {n} WITH (FORCE)"))
        admin.dispose()


def migrate(engine, what=command.upgrade, to="head"):
    with engine.begin() as conn:
        config = database._alembic_config()
        config.attributes["connection"] = conn
        what(config, to)


def look(engine):
    with engine.connect() as conn:
        return snapshot(conn)


def test_a_new_database_built_by_migrations_equals_the_models(new_db):
    by_migrations, by_models = new_db(), new_db()
    migrate(by_migrations)
    with by_models.begin() as conn:
        if conn.dialect.name == "postgresql":
            conn.execute(text("CREATE EXTENSION vector"))
        Base.metadata.create_all(conn)
    found = look(by_migrations)
    assert differences(look(by_models), found) == []
    assert {k[6:] for k in found if k.startswith("table ")} == set(Base.metadata.tables)  # and it really looked at every table
    if by_migrations.dialect.name == "postgresql":
        assert found["column document_chunks.embedding"].startswith("vector(768)")
        assert found["index ix_chunks_embedding_hnsw"] == "hnsw (embedding vector_cosine_ops)"
        assert found["foreign key conversations(user_id)"].endswith("CASCADE")


def test_running_the_migrations_twice_changes_nothing_and_keeps_the_data(new_db):
    engine = new_db()
    migrate(engine)
    with engine.begin() as c:
        c.execute(text(USER))
    before, statements = look(engine), []
    event.listen(engine, "before_cursor_execute", lambda conn, cur, sql, *a: statements.append(sql.strip().upper()))
    migrate(engine)
    assert not [s for s in statements if s.startswith(("CREATE", "ALTER", "DROP", "INSERT", "UPDATE", "DELETE"))]
    assert look(engine) == before
    with engine.connect() as c:
        assert c.execute(text("SELECT count(*) FROM users")).scalar() == 1


def test_downgrade_empties_an_empty_database_and_the_way_back_up_works(new_db):
    engine = new_db()
    migrate(engine)
    full = look(engine)
    migrate(engine, command.downgrade, "base")
    assert set(inspect(engine).get_table_names()) == {"alembic_version"}
    migrate(engine)
    assert look(engine) == full


def test_downgrade_is_refused_while_there_is_data_and_nothing_is_lost(new_db):
    engine = new_db()
    migrate(engine)
    before = look(engine)
    with engine.begin() as c:
        c.execute(text(USER))
    with pytest.raises(RuntimeError, match='table "users" has data'):
        migrate(engine, command.downgrade, "base")
    assert look(engine) == before and database.schema_problem(engine) is None
    with engine.connect() as c:
        assert c.execute(text("SELECT count(*) FROM users")).scalar() == 1


def _chat(c, id, user_id, token=None):
    c.execute(text("INSERT INTO conversations (id, title, user_id, persona_id, share_token, memory_type, is_pinned, is_archived, created_at, updated_at) "
                   "VALUES (:i, 'T', :u, 'p', :t, 'buffer', false, false, '2026-12-25 10:00:00', '2026-12-25 10:00:00')"), {"i": id, "u": user_id, "t": token})


def _old_database_with_chats(engine):
    """A database at 0001 (no foreign keys), with one normal chat and one whose owner is gone."""
    migrate(engine, to="0001")
    with engine.begin() as c:
        c.execute(text(USER))
        c.execute(text("INSERT INTO personas (id, name, avatar, system_prompt, personality, default_memory, temperature, domain, is_builtin, usage_count, created_at) "
                       "VALUES ('p', 'P', 'a', 's', 'x', 'buffer', 0.5, 'd', true, 0, '2026-12-25 10:00:00')"))
        _chat(c, "mine", "u1", "tok")
        _chat(c, "orphan", "ghost")
        for chat in ("mine", "orphan"):
            c.execute(text("INSERT INTO messages (id, conversation_id, role, content, token_count, has_entity_definition, created_at) "
                           "VALUES (:c, :c, 'user', 'hi', 1, false, '2026-12-25 10:00:00')"), {"c": chat})


def test_the_repair_keeps_every_chat_and_only_clears_the_owner_that_does_not_exist(new_db):
    engine = new_db()
    _old_database_with_chats(engine)
    missing = {l.split("(expected")[0].split(None, 1)[1].strip() for l in differences(_head(new_db), look(engine))}
    assert missing == {"foreign key conversations(user_id)", "foreign key entities(user_id)", "foreign key personas(owner_id)", "index ix_conversations_share_token"}
    migrate(engine)
    assert differences(_head(new_db), look(engine)) == []
    with engine.connect() as c:
        assert c.execute(text("SELECT id, user_id, share_token FROM conversations ORDER BY id")).all() == [("mine", "u1", "tok"), ("orphan", None, None)]
        assert c.execute(text("SELECT count(*) FROM messages")).scalar() == 2
    with pytest.raises(IntegrityError), engine.begin() as c:  # two chats can no longer share a link
        _chat(c, "copy", "u1", "tok")
    if engine.dialect.name == "postgresql":
        with pytest.raises(IntegrityError), engine.begin() as c:
            _chat(c, "new-orphan", "ghost")
        with engine.begin() as c:
            c.execute(text("DELETE FROM users"))
            assert c.execute(text("SELECT id FROM conversations")).scalars().all() == ["orphan"]


def test_the_repair_can_be_taken_back_without_losing_rows(new_db):
    engine = new_db()
    _old_database_with_chats(engine)
    before = look(engine)
    migrate(engine)
    migrate(engine, command.downgrade, "0001")
    assert look(engine) == before
    with engine.connect() as c:
        assert c.execute(text("SELECT count(*) FROM conversations")).scalar() == 2


def _head(new_db):
    engine = new_db()
    migrate(engine)
    return look(engine)


def test_there_is_one_line_of_migrations():
    assert len(ScriptDirectory.from_config(database._alembic_config()).get_heads()) == 1


# ---- what the server says and does at startup

def test_the_startup_check_names_the_problem_and_the_command(new_db):
    engine = new_db()
    assert "empty" in database.schema_problem(engine) and database.UPGRADE_COMMAND in database.schema_problem(engine)
    migrate(engine)
    assert database.schema_problem(engine) is None
    with engine.begin() as c:
        c.execute(text("UPDATE alembic_version SET version_num = 'from_the_future'"))
    assert "does not know" in database.schema_problem(engine)
    with engine.begin() as c:
        c.execute(text("DROP TABLE alembic_version"))
    assert "no migration version" in database.schema_problem(engine)


def test_a_database_that_is_behind_is_told_to_upgrade(new_db, monkeypatch):
    engine = new_db()
    migrate(engine)
    monkeypatch.setattr(ScriptDirectory, "get_current_head", lambda self: "9999")
    assert database.schema_problem(engine) == f"The database is at migration 0002 but this code needs 9999. Run: {database.UPGRADE_COMMAND}"


def test_startup_on_postgresql_refuses_an_old_schema_and_never_changes_it(new_db, monkeypatch):
    engine = new_db()
    if engine.dialect.name != "postgresql":
        pytest.skip("on SQLite the migrations run by themselves (next test)")
    monkeypatch.setattr(database, "engine", engine)
    with pytest.raises(RuntimeError, match="alembic -c backend/alembic.ini upgrade head"):
        database.init_db()
    assert inspect(engine).get_table_names() == []  # it did not help itself
    migrate(engine)
    statements = []
    event.listen(engine, "before_cursor_execute", lambda conn, cur, sql, *a: statements.append(sql.strip().upper()))
    monkeypatch.setattr(database, "vector_ready", False)
    database.init_db()
    assert database.vector_ready is True
    assert statements and all(s.startswith(("SELECT", "SHOW")) for s in statements)


def test_startup_on_sqlite_builds_the_schema_by_itself_but_refuses_a_file_from_before_migrations(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path}/new.db")
    monkeypatch.setattr(database, "engine", engine)
    database.init_db()
    assert database.schema_problem(engine) is None
    database.init_db()  # the next start
    old = create_engine(f"sqlite:///{tmp_path}/old.db")
    Base.metadata.create_all(old)
    monkeypatch.setattr(database, "engine", old)
    with pytest.raises(RuntimeError, match="before migrations existed"):
        database.init_db()


def test_the_comparison_sees_every_kind_of_difference():
    a = {"table users": "exists", "index ix_a": "UNIQUE on t(a)", "foreign key t(a)": "-> users(id) on delete CASCADE"}
    b = {"table users": "exists", "index ix_a": "on t(a)", "index ix_b": "on t(b)"}
    lines = differences(a, b)
    assert [l.split()[0] for l in lines] == ["MISSING", "DIFFERS", "EXTRA"] and differences(a, dict(a)) == []
