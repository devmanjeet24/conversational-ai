"""Embeddings: turning text into a vector (a list of 768 numbers that stands for its meaning), with Gemini.

Two jobs, two "task types" (Gemini makes slightly different vectors for each, so a question lands near the pieces that answer it):
  - embed_documents: the pieces of an uploaded file. Runs in the background, in batches, patient (30 s per batch; one retry, or
    up to 3 with growing waits when the service says "too many requests").
  - embed_query: the question of a chat message. Runs while the person waits, so it is impatient (8 s, no retry).

Both either return vectors or raise EmbeddingError. They never return made-up numbers and never leak the provider's error text:
the error carries only a fixed `reason` code, which is also all that is logged. Callers decide what to do (a failed question
search means the chat answers without documents; a failed document ends as "failed" with the reason in plain words).
"""
import asyncio
import logging
import random
from typing import List, Optional

from backend.app.core.config import settings
from backend.app.core.context_manager import count_tokens
from backend.app.core.usage import record_usage

logger = logging.getLogger(__name__)

# Plain sentences for the screen, by reason code
REASON_TEXT = {
    "no_key": "No Gemini key is set, so documents cannot be indexed or searched.",
    "timeout": "The embedding service took too long to answer.",
    "rate_limit": "The embedding service is rate-limited right now. Try again in a minute.",
    "busy": "The embedding service is busy right now.",
    "error": "The embedding service did not answer.",
}
_TRANSIENT = ("timeout", "rate_limit", "busy")
_RATE_LIMIT_WAITS = (5.0, 15.0, 30.0)  # seconds before try 2, 3, 4...: a per-minute quota needs time, asking again at once only makes it worse


def retry_wait(reason: str, attempt: int) -> Optional[float]:
    """Seconds to wait before trying again after failed try number `attempt` (from 1), or None to give up."""
    if reason == "rate_limit":
        if attempt >= settings.EMBED_RATE_LIMIT_ATTEMPTS:
            return None
        base = _RATE_LIMIT_WAITS[min(attempt, len(_RATE_LIMIT_WAITS)) - 1]
        return base + random.uniform(0, base * 0.2)  # a little randomness, so several documents do not all come back at the same moment
    if reason in _TRANSIENT and attempt == 1:
        return 1.5
    return None


async def _pause(seconds: float) -> None:
    await asyncio.sleep(seconds)


class EmbeddingError(Exception):
    def __init__(self, reason: str):
        super().__init__(reason)  # the message IS the reason code: nothing from the provider can end up in a log or a response
        self.reason = reason if reason in REASON_TEXT else "error"

    @property
    def text(self) -> str:
        return REASON_TEXT[self.reason]


def reason_of(e: BaseException) -> str:
    """A fixed reason code for any error from the embedding call."""
    if isinstance(e, (asyncio.TimeoutError, TimeoutError)):
        return "timeout"
    s = f"{type(e).__name__} {e}".lower()
    if any(k in s for k in ("429", "resource_exhausted", "quota", "rate limit", "ratelimit", "too many requests")):
        return "rate_limit"
    if any(k in s for k in ("503", "unavailable", "overloaded", "high demand")):
        return "busy"
    if any(k in s for k in ("timeout", "timed out", "deadline")):
        return "timeout"
    return "error"


class Embedder:
    def __init__(self):
        self._cached = None

    def available(self) -> bool:
        return bool(settings.GEMINI_API_KEY)

    def _client(self):
        """The LangChain wrapper around Gemini's embedding endpoint (one per key and model)."""
        ident = (settings.GEMINI_API_KEY, settings.EMBED_MODEL)
        if self._cached is None or self._cached[0] != ident:
            from langchain_google_genai import GoogleGenerativeAIEmbeddings
            self._cached = (ident, GoogleGenerativeAIEmbeddings(model=f"models/{settings.EMBED_MODEL}", google_api_key=settings.GEMINI_API_KEY))
        return self._cached[1]

    @staticmethod
    def _check(vectors, expected: int) -> List[List[float]]:
        """Right number of vectors, each exactly EMBED_DIM finite numbers; anything else is a provider fault, never stored."""
        import math
        if not isinstance(vectors, list) or len(vectors) != expected:
            raise EmbeddingError("error")
        for v in vectors:
            if not isinstance(v, (list, tuple)) or len(v) != settings.EMBED_DIM or not all(isinstance(x, (int, float)) and math.isfinite(x) for x in v):
                raise EmbeddingError("error")
        return [[float(x) for x in v] for v in vectors]

    @staticmethod
    def _record(tokens: int) -> None:
        # The service reports no token count for embeddings, so the input is counted here (marked as an estimate)
        record_usage("embed", "gemini-embedding", settings.EMBED_MODEL, tokens, 0, estimated=True)

    async def embed_documents(self, texts: List[str]) -> List[List[float]]:
        """One vector per text, in the same order. Raises EmbeddingError (the whole call fails: a half-embedded document is not stored)."""
        if not texts:
            return []
        if not self.available():
            raise EmbeddingError("no_key")
        out: List[List[float]] = []
        size = max(1, settings.EMBED_BATCH)
        for start in range(0, len(texts), size):
            batch = texts[start:start + size]
            out.extend(await self._batch_with_retry(batch))
        return out

    async def _batch_with_retry(self, batch: List[str]) -> List[List[float]]:
        attempt = 0
        while True:
            attempt += 1
            try:
                vectors = await asyncio.wait_for(
                    self._client().aembed_documents(batch, task_type="RETRIEVAL_DOCUMENT", output_dimensionality=settings.EMBED_DIM),
                    timeout=settings.EMBED_BATCH_TIMEOUT,
                )
                checked = self._check(vectors, len(batch))
                self._record(sum(count_tokens(t) for t in batch))
                return checked
            except EmbeddingError as e:
                last = e.reason
            except Exception as e:
                last = reason_of(e)
            logger.warning("Embedding a batch of %d failed (%s), attempt %d", len(batch), last, attempt)
            wait = retry_wait(last, attempt)
            if wait is None:
                raise EmbeddingError(last)
            await _pause(wait)

    async def embed_query(self, text: str) -> List[float]:
        """The vector of a question. Raises EmbeddingError quickly instead of making the chat wait."""
        text = (text or "").strip()
        if not text:
            raise EmbeddingError("error")
        if not self.available():
            raise EmbeddingError("no_key")
        try:
            vector = await asyncio.wait_for(
                self._client().aembed_query(text, task_type="RETRIEVAL_QUERY", output_dimensionality=settings.EMBED_DIM),
                timeout=settings.EMBED_QUERY_TIMEOUT,
            )
            checked = self._check([vector], 1)[0]
        except EmbeddingError:
            raise
        except Exception as e:
            reason = reason_of(e)
            logger.warning("Embedding a question failed (%s)", reason)
            raise EmbeddingError(reason)
        self._record(count_tokens(text))
        return checked


embedder = Embedder()
