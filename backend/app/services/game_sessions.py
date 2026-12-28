"""
Sessions, their recaps, and the campaign log that players read.

The campaign log is every session with a shared recap. Until the GM shares one, players
aren't told that the session exists, because a draft can hold what they haven't found out.
"""

import uuid

import aiosqlite

from app.models.game_session import Highlights
from app.services import highlights
from app.services.errors import ConflictError, NotFoundError, ValidationError
from app.services.events import emit_event, now_iso, prune_system_events
from app.utils import safe_json_loads


async def get(db: aiosqlite.Connection, session_id: str) -> dict:
    cursor = await db.execute("SELECT * FROM game_sessions WHERE id = ?", (session_id,))
    row = await cursor.fetchone()
    if row is None:
        raise NotFoundError("Session not found")
    return _parse(row)


def _parse(row: aiosqlite.Row) -> dict:
    return {**dict(row), "highlights": safe_json_loads(row["highlights"], default=None)}


async def list_for_ship(db: aiosqlite.Connection, ship_id: str, *, shared_only: bool) -> list[dict]:
    """The ship's sessions, newest first."""
    query = "SELECT * FROM game_sessions WHERE ship_id = ?"
    if shared_only:
        query += " AND shared_at IS NOT NULL"
    cursor = await db.execute(query + " ORDER BY number DESC", (ship_id,))
    return [_parse(row) for row in await cursor.fetchall()]


async def campaign_highlights(db: aiosqlite.Connection, ship_id: str, *, shared_only: bool) -> Highlights:
    """The highlights of all ended sessions together. Players' cards leave out sessions they can't see yet."""
    sessions = await list_for_ship(db, ship_id, shared_only=shared_only)
    return highlights.combine(Highlights(**s["highlights"]) for s in reversed(sessions) if s["highlights"])


async def start(db: aiosqlite.Connection, ship_id: str, title: str | None) -> dict:
    cursor = await db.execute(
        "SELECT number FROM game_sessions WHERE ship_id = ? AND ended_at IS NULL", (ship_id,)
    )
    if row := await cursor.fetchone():
        raise ConflictError(f"Session {row['number']} is still running. End it first.")
    session_id, now = str(uuid.uuid4()), now_iso()
    await db.execute(
        """
        INSERT INTO game_sessions (id, ship_id, number, title, posture_at_start, started_at, created_at, updated_at)
        VALUES (?, ?, (SELECT COALESCE(MAX(number), 0) + 1 FROM game_sessions WHERE ship_id = ?), ?,
            (SELECT posture FROM posture_state WHERE ship_id = ?), ?, ?, ?)
        """,
        (session_id, ship_id, ship_id, title, ship_id, now, now, now),
    )
    return await _logged(db, session_id, "started")


async def end(db: aiosqlite.Connection, session_id: str) -> dict:
    await _set_once(db, session_id, "ended_at", "This session has already ended.")
    session = await get(db, session_id)
    counts = highlights.count(session, await events_during(db, session))
    await db.execute("UPDATE game_sessions SET highlights = ? WHERE id = ?", (counts.model_dump_json(), session_id))
    return await _logged(db, session_id, "ended")


async def share(db: aiosqlite.Connection, session_id: str) -> dict:
    """Show the recap to players. From then on the session's old events may be dropped."""
    session = await get(db, session_id)
    if session["ended_at"] is None:
        raise ConflictError("End the session before you share its recap.")
    if not session["recap"].strip():
        raise ValidationError("Write a recap before you share it.")
    await _set_once(db, session_id, "shared_at", "This recap is already shared.")
    shared = await _logged(db, session_id, "recap shared")
    await prune_system_events(db, session["ship_id"])
    return shared


async def unshare(db: aiosqlite.Connection, session_id: str) -> dict:
    """Take a recap back, for one that said too much."""
    await get(db, session_id)
    await db.execute(
        "UPDATE game_sessions SET shared_at = NULL, updated_at = ? WHERE id = ?", (now_iso(), session_id)
    )
    return await _logged(db, session_id, "recap hidden")


async def update(db: aiosqlite.Connection, session_id: str, changes: dict) -> dict:
    session = await get(db, session_id)
    if session["shared_at"] and not changes.get("recap", session["recap"]).strip():
        raise ValidationError("Players can see this recap. Hide it before you empty it.")
    for column, value in changes.items():
        await db.execute(
            f"UPDATE game_sessions SET {column} = ?, updated_at = ? WHERE id = ?",  # noqa: S608 - a model field
            (value, now_iso(), session_id),
        )
    return await get(db, session_id)


async def delete(db: aiosqlite.Connection, session_id: str) -> None:
    await get(db, session_id)
    await db.execute("DELETE FROM game_sessions WHERE id = ?", (session_id,))


async def events_during(db: aiosqlite.Connection, session: dict) -> list[dict]:
    """The ship log of a session, oldest first, as rows of the events table."""
    cursor = await db.execute(
        """
        SELECT * FROM events WHERE ship_id = ? AND created_at >= ? AND created_at <= COALESCE(?, '9999')
        ORDER BY created_at, rowid
        """,
        (session["ship_id"], session["started_at"], session["ended_at"]),
    )
    return [dict(row) for row in await cursor.fetchall()]


async def _set_once(db: aiosqlite.Connection, session_id: str, column: str, already: str) -> None:
    """Stamp a time that is still empty, so that a double click counts once."""
    await get(db, session_id)
    now = now_iso()
    cursor = await db.execute(
        f"UPDATE game_sessions SET {column} = ?, updated_at = ? WHERE id = ? AND {column} IS NULL",  # noqa: S608
        (now, now, session_id),
    )
    if cursor.rowcount == 0:
        raise ConflictError(already)


async def _logged(db: aiosqlite.Connection, session_id: str, what: str) -> dict:
    """Note it for the GM only: players' ship log stays in the story."""
    session = await get(db, session_id)
    await emit_event(
        db,
        session["ship_id"],
        "game_session",
        f"Session {session['number']} {what}",
        data={"session_id": session_id},
        transmitted=False,
    )
    return session
