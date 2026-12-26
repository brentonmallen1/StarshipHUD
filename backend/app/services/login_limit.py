"""
Limit on password guesses.

Counts live in memory, like the live-update counter: the app runs one worker, and a
restart that forgets them costs an attacker more time than it saves.
"""

import time

WINDOW_SECONDS = 5 * 60
# Low enough to make guessing hopeless, high enough for a player who mistypes.
MAX_PER_ACCOUNT = 10
# One address can be a whole table of players behind one router, so this is looser.
# It stops one common password being tried against many usernames.
MAX_PER_ADDRESS = 50


class LoginLimiter:
    """Counts recent login attempts per address, and per address and username."""

    def __init__(self) -> None:
        self._attempts: dict[tuple[str, ...], list[float]] = {}

    def start(self, address: str, username: str) -> int:
        """Count an attempt. Returns 0 if it may go ahead, else the seconds to wait.

        The attempt counts before the password is checked, so requests sent at the
        same moment cannot all pass. The username is only limited per address:
        otherwise anyone could lock a player out by guessing wrong on purpose.
        """
        now = time.monotonic()
        self._forget_old(now)
        keys = {(address,): MAX_PER_ADDRESS, (address, username.lower()): MAX_PER_ACCOUNT}
        waits = [
            self._attempts[key][0] + WINDOW_SECONDS - now
            for key, limit in keys.items()
            if len(self._attempts.get(key, [])) >= limit
        ]
        if waits:
            return int(max(waits)) + 1
        for key in keys:
            self._attempts.setdefault(key, []).append(now)
        return 0

    def succeeded(self, address: str, username: str) -> None:
        """A correct password clears the account's count and is not a guess."""
        self._attempts.pop((address, username.lower()), None)
        if self._attempts.get((address,)):
            self._attempts[(address,)].pop()

    def clear(self) -> None:
        self._attempts.clear()

    def _forget_old(self, now: float) -> None:
        for key, times in list(self._attempts.items()):
            recent = [t for t in times if now - t < WINDOW_SECONDS]
            if recent:
                self._attempts[key] = recent
            else:
                del self._attempts[key]


login_limiter = LoginLimiter()
