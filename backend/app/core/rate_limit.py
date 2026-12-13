"""A small in-memory limiter for sign-in and sign-up.

Counts failures per key (client address + email) in a sliding window. It lives in this process only, which is right for one
server. If the API ever runs on several servers, move the counters to Redis or the database.
"""
import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request, status


class FailureLimiter:
    def __init__(self, max_failures: int, window_seconds: int):
        self.max_failures = max_failures
        self.window = window_seconds
        self._hits = defaultdict(deque)
        self._lock = threading.Lock()

    def _trim(self, key: str, now: float) -> deque:
        q = self._hits[key]
        while q and now - q[0] > self.window:
            q.popleft()
        if not q:
            self._hits.pop(key, None)
        return q

    def check(self, key: str) -> None:
        """Raise 429 when this key has used up its failures."""
        now = time.monotonic()
        with self._lock:
            q = self._trim(key, now)
            if len(q) >= self.max_failures:
                retry = max(1, int(self.window - (now - q[0])))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"Too many attempts. Try again in {max(1, retry // 60)} minute(s).",
                    headers={"Retry-After": str(retry)},
                )

    def fail(self, key: str) -> None:
        with self._lock:
            self._hits[key].append(time.monotonic())

    def reset(self, key: str) -> None:
        with self._lock:
            self._hits.pop(key, None)

    def clear(self) -> None:
        with self._lock:
            self._hits.clear()


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


from backend.app.core.config import settings  # noqa: E402

# 5 wrong passwords per address + email per 15 minutes; REGISTER_RATE_LIMIT new accounts per address per hour
login_limiter = FailureLimiter(max_failures=5, window_seconds=15 * 60)
# Password reset: every "forgot password" request counts (per address); wrong reset tokens are limited like wrong passwords
forgot_limiter = FailureLimiter(max_failures=max(1, settings.FORGOT_RATE_LIMIT), window_seconds=60 * 60)
reset_limiter = FailureLimiter(max_failures=10, window_seconds=15 * 60)
verify_limiter = FailureLimiter(max_failures=10, window_seconds=15 * 60)  # wrong verification tokens, per address
resend_limiter = FailureLimiter(max_failures=max(1, settings.VERIFY_RESEND_LIMIT), window_seconds=60 * 60)  # every resend, per account
shared_limiter = FailureLimiter(max_failures=30, window_seconds=15 * 60)  # unknown share links, per address: guessing is not practical
register_limiter = FailureLimiter(max_failures=max(1, settings.REGISTER_RATE_LIMIT), window_seconds=60 * 60)
