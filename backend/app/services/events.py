"""
Event emission.

Every state change that belongs in the ship log / alert feed / GM audit trail goes
through ``emit_event`` so rows are shaped consistently.

``transmitted`` decides whether players can see the event (players only ever
receive transmitted events). GM-authoring changes -- hidden contacts, layout and
preset edits, anything about content players haven't been shown -- must pass
``transmitted=False``.

``emit_event`` never commits: callers commit (or roll back) together with the
state change the event describes.
"""

import json
import uuid
from datetime import UTC, datetime
from typing import Any

import aiosqlite

from app.services.errors import NotFoundError, ValidationError

# Maximum number of system-generated events to keep per ship.
# What the GM wrote is exempt: log entries (source='gm'), transmissions, and alerts players haven't got yet.
SYSTEM_EVENT_CAP = 250
# While a session's recap isn't shared, its events are kept beyond that cap, because the GM
# writes the recap from them. This still bounds a session that nobody ends.
SESSION_EVENT_CAP = 5000
# Event types the player alert feed lists and lets players acknowledge/clear
# (mirrors ALERT_EVENT_TYPES in frontend AlertFeedWidget).
ALERT_EVENT_TYPES = {"alert", "status_change", "posture_change", "cascade_failure"}


def now_iso() -> str:
    return datetime.now(UTC).isoformat()


async def prune_system_events(db: aiosqlite.Connection, ship_id: str) -> None:
    """Drop cleared alerts, and the oldest system events beyond the caps above.

    Age counts from when players got an entry, or an alert prepared long ago would go right after it is shown.
    """
    await db.execute(
        """
        WITH logged AS (
            SELECT id, COALESCE(transmitted_at, created_at) AS logged_at, cleared,
                source = 'system' AND type != 'transmission_received' AND (type != 'alert' OR transmitted) AS capped
            FROM events WHERE ship_id = :ship
        )
        DELETE FROM events WHERE id IN (
            SELECT id FROM (
                SELECT *, ROW_NUMBER() OVER (PARTITION BY capped, cleared ORDER BY logged_at DESC) AS age FROM logged
            )
            WHERE (capped AND age > :session_cap) OR ((cleared OR (capped AND age > :cap)) AND NOT EXISTS (
                SELECT 1 FROM game_sessions WHERE ship_id = :ship AND shared_at IS NULL
                AND logged_at BETWEEN started_at AND COALESCE(ended_at, '9999')))
        )
        """,
        {"ship": ship_id, "cap": SYSTEM_EVENT_CAP, "session_cap": SESSION_EVENT_CAP},
    )


async def set_transmitted(db: aiosqlite.Connection, event_id: str, transmitted: bool) -> None:
    """The GM shows an entry to players, or takes it back as if they never saw it."""
    await db.execute(
        """
        UPDATE events SET transmitted = :on, transmitted_at = CASE WHEN :on THEN :now END
        WHERE id = :id AND transmitted != :on
        """,
        {"on": transmitted, "now": now_iso(), "id": event_id},
    )


async def clear(db: aiosqlite.Connection, event_id: str) -> None:
    """Take an alert or a message off the consoles. A session's log keeps it, because clearing is routine in play."""
    cursor = await db.execute("SELECT ship_id, type FROM events WHERE id = ?", (event_id,))
    if (event := await cursor.fetchone()) is None:
        raise NotFoundError("Event not found")
    if event["type"] == "transmission_received":
        # Not `cleared`: the GM still has the message, and may transmit it again
        await db.execute(
            """
            UPDATE events SET transmitted = 0, transmitted_at = COALESCE(transmitted_at, created_at)
            WHERE id = ? AND transmitted
            """,
            (event_id,),
        )
        return
    if event["type"] not in ALERT_EVENT_TYPES:
        raise ValidationError("Only alerts and transmissions can be cleared")
    await db.execute("UPDATE events SET cleared = 1 WHERE id = ?", (event_id,))
    await prune_system_events(db, event["ship_id"])


async def emit_event(
    db: aiosqlite.Connection,
    ship_id: str,
    type: str,
    message: str,
    *,
    severity: str = "info",
    data: dict[str, Any] | None = None,
    transmitted: bool = True,
    source: str = "system",
    event_id: str | None = None,
    created_at: str | None = None,
    prune: bool = True,
) -> str:
    """Insert an event row (without committing) and return its id."""
    event_id = event_id or str(uuid.uuid4())
    await db.execute(
        """
        INSERT INTO events (id, ship_id, type, severity, message, data, transmitted, source, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            event_id,
            ship_id,
            type,
            severity,
            message,
            json.dumps(data or {}),
            1 if transmitted else 0,
            source,
            created_at or now_iso(),
        ),
    )
    if prune and source == "system":
        await prune_system_events(db, ship_id)
    return event_id
