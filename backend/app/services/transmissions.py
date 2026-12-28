"""
Encrypted transmissions: what players may read, and decryption attempts.

The message text of an encrypted transmission stays on the server until it is
decrypted. Players get the same text with its letters blacked out.
"""

import json
from datetime import UTC, datetime, timedelta

import aiosqlite

from app.services.errors import ConflictError, NotFoundError, ValidationError
from app.utils import safe_json_loads

EVENT_TYPE = "transmission_received"

# (attempts before the GM must reset it, seconds between attempts).
# Mirrors DIFFICULTY_CONFIG in frontend components/minigames/config.ts.
DIFFICULTY = {"easy": (5, 15), "medium": (3, 30), "hard": (2, 60)}
DEFAULT_DIFFICULTY = "easy"

# The easy minigame asks players to order five fragments by reading how each one
# starts, so those openings must stay readable. Same split as DecryptionModal.tsx.
FRAGMENT_COUNT = 5
FRAGMENT_OPENING = 12


def _black_out(text: str) -> str:
    return "".join("█" if ch.isalnum() else ch for ch in text)


def redact(text: str, difficulty: str) -> str:
    """`text` as an undecrypted message, with its spacing and length unchanged."""
    if difficulty != "easy":
        return _black_out(text)
    words = text.split(" ")
    size = -(-len(words) // FRAGMENT_COUNT)
    fragments = [" ".join(words[i : i + size]) for i in range(0, len(words), size)]
    return " ".join(f[:FRAGMENT_OPENING] + _black_out(f[FRAGMENT_OPENING:]) for f in fragments)


def for_player(event: dict) -> dict:
    """The event as a player may see it."""
    data = event["data"]
    if event["type"] != EVENT_TYPE or not data.get("encrypted") or data.get("decrypted"):
        return event
    text = redact(str(data.get("text") or ""), data.get("difficulty") or DEFAULT_DIFFICULTY)
    return {**event, "data": {**data, "text": text}}


async def record_decryption(db: aiosqlite.Connection, event_id: str, success: bool) -> None:
    """Record one finished minigame: unlock the message, or count the failure.

    The minigame runs in the browser, so its result is taken on trust. A win
    during the cooldown counts, because another player's failure may have
    started that cooldown while this game was running.
    """
    cursor = await db.execute("SELECT type, data FROM events WHERE id = ?", (event_id,))
    row = await cursor.fetchone()
    if row is None:
        raise NotFoundError("Event not found")
    data = safe_json_loads(row["data"], default={}, field_name="data") or {}
    if row["type"] != EVENT_TYPE or not data.get("encrypted"):
        raise ValidationError("This event is not an encrypted transmission")
    if data.get("decrypted"):
        return
    if data.get("decryption_locked"):
        raise ConflictError("Decryption is locked until the GM resets it")

    if success:
        data["decrypted"] = True
    else:
        max_attempts, cooldown = DIFFICULTY.get(data.get("difficulty"), DIFFICULTY[DEFAULT_DIFFICULTY])
        attempts = (data.get("decryption_attempts") or 0) + 1
        data["decryption_attempts"] = attempts
        data["decryption_locked"] = attempts >= max_attempts
        data["decryption_cooldown_until"] = (
            None if attempts >= max_attempts else (datetime.now(UTC) + timedelta(seconds=cooldown)).isoformat()
        )
    cursor = await db.execute(
        "UPDATE events SET data = ? WHERE id = ? AND data = ?", (json.dumps(data), event_id, row["data"])
    )
    if cursor.rowcount == 0:
        # Another player's attempt landed first; count this one on top of it
        return await record_decryption(db, event_id, success)
    await db.commit()
