"""Vectors (lists of numbers that stand for the meaning of a text) in the database.

On PostgreSQL the column is pgvector's `vector(N)`, so the database can search it with its own `<=>` (cosine distance) operator.
On SQLite (the automated tests) the same column is plain text holding a JSON list, and the search is done in Python with
`cosine_similarity`. One column type, two storage forms: the rest of the code never has to know which one it is talking to.
"""
import json
import math
from typing import List, Optional, Sequence

from sqlalchemy.types import Text, TypeDecorator, UserDefinedType


def to_literal(values: Sequence[float]) -> str:
    """pgvector's text form of a vector: '[0.1,0.2,...]'. Also what a query vector is sent as (CAST(:v AS vector))."""
    return "[" + ",".join(repr(float(x)) for x in values) + "]"


def check_vector(values: Sequence[float], dim: int) -> List[float]:
    """The vector as a list of floats, or ValueError: wrong length, a non-number, or NaN/infinity would corrupt a search."""
    out = [float(x) for x in values]  # raises ValueError/TypeError on junk
    if len(out) != dim:
        raise ValueError(f"A vector needs {dim} numbers, got {len(out)}")
    if not all(math.isfinite(x) for x in out):
        raise ValueError("A vector may only hold finite numbers")
    return out


def cosine_similarity(a: Sequence[float], b: Sequence[float]) -> float:
    """1.0 = same direction (same meaning), 0 = unrelated, -1 = opposite. Zero vectors count as unrelated (0.0)."""
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


class _PGVector(UserDefinedType):
    cache_ok = True

    def __init__(self, dim: int):
        self.dim = dim

    def get_col_spec(self, **kw) -> str:
        return f"vector({self.dim})"


class Vector(TypeDecorator):
    """A fixed-size vector column: `vector(dim)` on PostgreSQL, JSON text on SQLite. Python side: a list of floats."""
    impl = Text
    cache_ok = True

    def __init__(self, dim: int):
        super().__init__()
        self.dim = dim

    def load_dialect_impl(self, dialect):
        if dialect.name == "postgresql":
            return dialect.type_descriptor(_PGVector(self.dim))
        return dialect.type_descriptor(Text())

    def process_bind_param(self, value: Optional[Sequence[float]], dialect):
        if value is None:
            return None
        checked = check_vector(value, self.dim)
        return to_literal(checked) if dialect.name == "postgresql" else json.dumps(checked)

    def process_result_value(self, value, dialect) -> Optional[List[float]]:
        if value is None:
            return None
        if isinstance(value, (list, tuple)):
            return [float(x) for x in value]
        return [float(x) for x in json.loads(value)]  # '[0.1,0.2]' is valid JSON in both forms
