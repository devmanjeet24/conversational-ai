"""A fake embedder for the knowledge-base tests: no network, no key, no cost, and fully predictable.

It turns a text into a 768-number vector by counting its words (each word lands in a fixed slot chosen by a hash), then scales
it to length 1. Two texts that share words get a high cosine similarity and texts with no shared word get 0, which is enough
to test ranking, thresholds and user isolation without a real model.
"""
import hashlib
import math
import re
from typing import List

from backend.app.core.config import settings

_WORD = re.compile(r"[a-z0-9]+")


def fake_embed(text: str, dim: int = 0) -> List[float]:
    dim = dim or settings.EMBED_DIM
    v = [0.0] * dim
    for w in _WORD.findall((text or "").lower()):
        v[int(hashlib.md5(w.encode()).hexdigest(), 16) % dim] += 1.0
    norm = math.sqrt(sum(x * x for x in v))
    return [x / norm for x in v] if norm else v
