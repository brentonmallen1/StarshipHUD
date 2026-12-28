"""
Which player screens are open, for the GM's "At the consoles" list.

Each screen reports itself while it is open. Nothing is stored: this only answers who is
here now. A screen counts as gone after a silence, not when its connection closes, because
a phone that loses its Wi-Fi can leave a connection open on the server for many minutes.
Like the change broker, this assumes a single application process.
"""

import time
from dataclasses import dataclass

# Screens report at least every 15 s of quiet, so this survives two lost reports
GONE_AFTER_SECONDS = 45.0


@dataclass
class Screen:
    id: str
    name: str | None
    panel_slug: str | None
    seen: float


_screens: dict[tuple[str, str], Screen] = {}


def report(ship_id: str, screen_id: str, name: str | None, panel_slug: str | None) -> None:
    """A screen says that it is open, who uses it and which console it shows."""
    _forget_gone()
    _screens[(ship_id, screen_id)] = Screen(screen_id, name, panel_slug, time.monotonic())


def open_screens(ship_id: str) -> list[Screen]:
    """The ship's open screens, in the order they joined."""
    _forget_gone()
    return [screen for (ship, _), screen in _screens.items() if ship == ship_id]


def clear() -> None:
    _screens.clear()


def _forget_gone() -> None:
    oldest = time.monotonic() - GONE_AFTER_SECONDS
    for key in [key for key, screen in _screens.items() if screen.seen < oldest]:
        del _screens[key]
