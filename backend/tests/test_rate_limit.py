"""The in-memory limiter behind sign-in, sign-up and the reset links (the API side is in test_security and test_password_reset)."""
import pytest
from fastapi import HTTPException

from backend.app.core import rate_limit
from backend.app.core.rate_limit import FailureLimiter


@pytest.fixture()
def clock(monkeypatch):
    now = {"t": 1000.0}
    monkeypatch.setattr(rate_limit.time, "monotonic", lambda: now["t"])
    return now


def blocked(limiter, key="a"):
    try:
        limiter.check(key)
        return None
    except HTTPException as e:
        return e


def test_it_blocks_after_the_allowed_failures_and_says_when_to_come_back(clock):
    lim = FailureLimiter(max_failures=3, window_seconds=600)
    for _ in range(3):
        assert blocked(lim) is None
        lim.fail("a")
    clock["t"] += 60
    e = blocked(lim)
    assert e.status_code == 429 and e.headers["Retry-After"] == "540" and "9 minute" in e.detail


def test_checking_is_not_a_failure(clock):
    lim = FailureLimiter(max_failures=1, window_seconds=600)
    assert all(blocked(lim) is None for _ in range(10))


def test_each_failure_expires_on_its_own(clock):
    lim = FailureLimiter(max_failures=2, window_seconds=100)
    lim.fail("a")
    clock["t"] += 60
    lim.fail("a")
    assert blocked(lim)
    clock["t"] += 41  # only the first one is older than the window now
    assert blocked(lim) is None
    lim.fail("a")
    assert blocked(lim)


def test_one_key_never_blocks_another(clock):
    lim = FailureLimiter(max_failures=1, window_seconds=100)
    lim.fail("a")
    assert blocked(lim, "a") and blocked(lim, "b") is None


def test_reset_forgets_one_key_and_clear_forgets_all(clock):
    lim = FailureLimiter(max_failures=1, window_seconds=100)
    lim.fail("a")
    lim.fail("b")
    lim.reset("a")
    assert blocked(lim, "a") is None and blocked(lim, "b")
    lim.clear()
    assert blocked(lim, "b") is None


def test_expired_keys_do_not_pile_up_in_memory(clock):
    lim = FailureLimiter(max_failures=1, window_seconds=100)
    lim.fail("a")
    clock["t"] += 101
    lim.check("a")
    assert "a" not in lim._hits
