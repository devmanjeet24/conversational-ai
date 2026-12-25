"""Compares the schema of two PostgreSQL databases. READ-ONLY on both: it only reads the catalogue, never a row of anybody's data.

Used before `alembic stamp`: is the real database really the same as a fresh one built by the migrations?
    REFERENCE_DATABASE_URL=<a throw-away database after "alembic upgrade head"> .venv/bin/python -m backend.scripts.schema_compare
The other side is DATABASE_URL (the environment, or backend/.env). Exit code 0 = no difference, 1 = differences (printed).
"""
import os
import sys

from sqlalchemy import create_engine, inspect, text

IGNORED = {"alembic_version"}


def snapshot(conn) -> dict:
    """{name of a thing: what it looks like}, for every table, column, key and index. Names the database made up itself are left out."""
    insp, out = inspect(conn), {}
    pg = conn.dialect.name == "postgresql"
    for table in sorted(set(insp.get_table_names()) - IGNORED):
        out[f"table {table}"] = "exists"
        types = {}
        if pg:  # the exact type, also for vector(768), which SQLAlchemy does not know
            types = dict(conn.execute(text(
                "SELECT attname, format_type(atttypid, atttypmod) FROM pg_attribute "
                "WHERE attrelid = to_regclass(quote_ident(:t)) AND attnum > 0 AND NOT attisdropped"), {"t": table}).all())
        for c in insp.get_columns(table):
            kind = types.get(c["name"]) or str(c["type"])
            out[f"column {table}.{c['name']}"] = f"{kind}, {'NULL' if c['nullable'] else 'NOT NULL'}, default {c['default']}"
        out[f"primary key {table}"] = ", ".join(insp.get_pk_constraint(table)["constrained_columns"])
        for f in insp.get_foreign_keys(table):
            out[f"foreign key {table}({', '.join(f['constrained_columns'])})"] = \
                f"-> {f['referred_table']}({', '.join(f['referred_columns'])}) on delete {(f.get('options') or {}).get('ondelete') or 'NO ACTION'}"
        for u in insp.get_unique_constraints(table):
            out[f"unique constraint {table}({', '.join(u['column_names'])})"] = "exists"
        for c in insp.get_check_constraints(table):
            out[f"check {table}.{c['name']}"] = c["sqltext"]
        for i in insp.get_indexes(table):
            if not i.get("duplicates_constraint"):
                out[f"index {i['name']}"] = f"{'UNIQUE ' if i['unique'] else ''}on {table}({', '.join(str(n) for n in i['column_names'])})"
        if pg:
            for name, definition in conn.execute(text(
                    "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = current_schema() AND tablename = :t AND indexdef NOT LIKE '%USING btree%'"), {"t": table}):
                out[f"index {name}"] = definition.split(" USING ", 1)[1]
    return out


def differences(expected: dict, actual: dict) -> list:
    """One line per difference; an empty list means the same schema."""
    lines = []
    for key in sorted(set(expected) | set(actual)):
        want, have = expected.get(key), actual.get(key)
        if want == have:
            continue
        if have is None:
            lines.append(f"MISSING  {key}  (expected: {want})")
        elif want is None:
            lines.append(f"EXTRA    {key}  ({have})")
        else:
            lines.append(f"DIFFERS  {key}  (expected: {want} | found: {have})")
    return lines


def read_only_snapshot(url: str) -> dict:
    engine = create_engine(url.replace("postgresql://", "postgresql+psycopg2://", 1), connect_args={"connect_timeout": 15})
    try:
        with engine.connect().execution_options(postgresql_readonly=True) as conn:  # the server itself refuses any write
            assert conn.execute(text("SELECT current_setting('transaction_read_only')")).scalar() == "on"
            return snapshot(conn)
    finally:
        engine.dispose()


def main() -> int:
    from dotenv import dotenv_values
    reference = os.environ.get("REFERENCE_DATABASE_URL", "")
    target = os.environ.get("DATABASE_URL") or dotenv_values(os.path.join(os.path.dirname(__file__), "..", ".env")).get("DATABASE_URL", "")
    if not (reference.startswith("postgresql://") and target.startswith("postgresql://")):
        print("Both REFERENCE_DATABASE_URL and DATABASE_URL must be postgresql:// addresses.")
        return 2
    expected, actual = read_only_snapshot(reference), read_only_snapshot(target)
    found = differences(expected, actual)
    print(f"Compared {len(expected)} expected things (tables, columns, keys, indexes). Differences: {len(found)}")
    print("\n".join(found))
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
