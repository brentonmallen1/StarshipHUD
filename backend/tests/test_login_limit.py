"""Tests for the limit on password guesses."""

import pytest

from app.services import login_limit
from app.services.login_limit import MAX_PER_ACCOUNT, MAX_PER_ADDRESS, WINDOW_SECONDS, LoginLimiter


@pytest.fixture
def clock(monkeypatch):
    """A clock the test moves by hand."""
    now = [1000.0]
    monkeypatch.setattr(login_limit.time, "monotonic", lambda: now[0])
    return now


def test_guesses_run_out_and_come_back(clock):
    # Given every allowed guess at one account was used, in any letter case
    limiter = LoginLimiter()
    assert [limiter.start("a", "GM" if i % 2 else "gm") for i in range(MAX_PER_ACCOUNT)] == [0] * MAX_PER_ACCOUNT
    # Then the next one waits, but another player at the same address does not
    assert 0 < limiter.start("a", "gm") <= WINDOW_SECONDS + 1
    assert limiter.start("a", "player") == 0
    # And the same account can still log in from elsewhere
    assert limiter.start("b", "gm") == 0
    # When the window has passed, then guessing is possible again
    clock[0] += WINDOW_SECONDS
    assert limiter.start("a", "gm") == 0


def test_one_address_cannot_try_many_usernames(clock):
    limiter = LoginLimiter()
    assert [limiter.start("a", f"user{i}") for i in range(MAX_PER_ADDRESS)] == [0] * MAX_PER_ADDRESS
    assert limiter.start("a", "someone-new") > 0


def test_correct_passwords_are_not_guesses(clock):
    # Given more correct logins than the address may guess
    limiter = LoginLimiter()
    for _ in range(MAX_PER_ADDRESS + 1):
        assert limiter.start("a", "gm") == 0
        limiter.succeeded("a", "gm")
    # Then the address is still welcome
    assert limiter.start("a", "gm") == 0
