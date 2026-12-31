"""
Event API endpoints.
"""

import json

import aiosqlite
from fastapi import APIRouter, Depends, HTTPException, Query

from app.database import get_db
from app.models.event import DecryptionAttempt, Event, EventCreate, EventUpdate
from app.services import events as event_service
from app.services.authz import Authz, AuthzDep
from app.services.events import emit_event
from app.services.transmissions import for_player, record_decryption
from app.utils import safe_json_loads

router = APIRouter()

def parse_event(row: aiosqlite.Row) -> dict:
    """Parse event row, converting JSON fields."""
    result = dict(row)
    result["data"] = safe_json_loads(result["data"], default={}, field_name="data")
    result["transmitted"] = bool(result.get("transmitted", 1))
    result["source"] = result.get("source", "system")
    return result


def event_for(authz: Authz, row: aiosqlite.Row) -> dict:
    """The event as this caller may see it: players get no undecrypted message text."""
    event = parse_event(row)
    return for_player(event) if authz.is_player else event


@router.get("", response_model=list[Event])
async def list_events(
    authz: AuthzDep,
    ship_id: str | None = Query(None),
    type: str | None = Query(None),
    types: str | None = Query(None),
    severity: str | None = Query(None),
    transmitted: bool | None = Query(None),
    source: str | None = Query(None),
    limit: int = Query(50, le=500),
    since: str | None = Query(None),
    db: aiosqlite.Connection = Depends(get_db),
):
    """List events, optionally filtered. Players only ever see transmitted events."""
    if authz.is_player:
        transmitted = True
    query = "SELECT * FROM events WHERE NOT cleared"
    params = []

    if ship_id:
        query += " AND ship_id = ?"
        params.append(ship_id)
    if type:
        query += " AND type = ?"
        params.append(type)
    if types:
        # Support comma-separated list of types
        type_list = types.split(",")
        placeholders = ",".join("?" * len(type_list))
        query += f" AND type IN ({placeholders})"
        params.extend(type_list)
    if severity:
        query += " AND severity = ?"
        params.append(severity)
    if transmitted is not None:
        query += " AND transmitted = ?"
        params.append(1 if transmitted else 0)
    if source:
        query += " AND source = ?"
        params.append(source)
    if since:
        query += " AND created_at > ?"
        params.append(since)

    # What players see is newest when it was sent, which can be long after the GM wrote it
    query += f" ORDER BY {'COALESCE(transmitted_at, created_at)' if transmitted else 'created_at'} DESC LIMIT ?"
    params.append(limit)

    cursor = await db.execute(query, params)
    rows = await cursor.fetchall()
    return [event_for(authz, row) for row in rows]


@router.get("/{event_id}", response_model=Event)
async def get_event(event_id: str, authz: AuthzDep, db: aiosqlite.Connection = Depends(get_db)):
    """Get an event by ID."""
    cursor = await db.execute("SELECT * FROM events WHERE id = ?", (event_id,))
    row = await cursor.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Event not found")
    return event_for(authz, row)


@router.post("", response_model=Event)
async def create_event(event: EventCreate, db: aiosqlite.Connection = Depends(get_db)):
    """Create a new event."""
    event_id = await emit_event(
        db,
        event.ship_id,
        event.type,
        event.message,
        severity=event.severity.value,
        data=event.data,
        transmitted=event.transmitted,
        source=event.source,
    )
    await db.commit()

    cursor = await db.execute("SELECT * FROM events WHERE id = ?", (event_id,))
    return parse_event(await cursor.fetchone())


@router.delete("/{event_id}")
async def delete_event(event_id: str, db: aiosqlite.Connection = Depends(get_db)):
    """Delete an event for good, also from the log of its session (GM only)."""
    cursor = await db.execute("DELETE FROM events WHERE id = ?", (event_id,))
    if cursor.rowcount == 0:
        raise HTTPException(status_code=404, detail="Event not found")
    await db.commit()
    return {"deleted": True}


@router.post("/{event_id}/clear")
async def clear_event(event_id: str, db: aiosqlite.Connection = Depends(get_db)):
    """Take an alert off the feed, or a message off the transmission console."""
    await event_service.clear(db, event_id)
    await db.commit()
    return {"cleared": True}


@router.patch("/{event_id}", response_model=Event)
async def update_event(
    event_id: str,
    updates: EventUpdate,
    authz: AuthzDep,
    db: aiosqlite.Connection = Depends(get_db),
):
    """Update an event (GM only)."""
    cursor = await db.execute("SELECT * FROM events WHERE id = ?", (event_id,))
    existing = await cursor.fetchone()
    if not existing:
        raise HTTPException(status_code=404, detail="Event not found")

    # Build update query dynamically
    fields = []
    params = []

    if updates.type is not None:
        fields.append("type = ?")
        params.append(updates.type)
    if updates.severity is not None:
        fields.append("severity = ?")
        params.append(updates.severity.value)
    if updates.message is not None:
        fields.append("message = ?")
        params.append(updates.message)
    if updates.data is not None:
        fields.append("data = ?")
        params.append(json.dumps(updates.data))
    if updates.source is not None:
        fields.append("source = ?")
        params.append(updates.source)

    if fields:
        query = f"UPDATE events SET {', '.join(fields)} WHERE id = ?"
        params.append(event_id)
        await db.execute(query, params)
    if updates.transmitted is not None:
        await event_service.set_transmitted(db, event_id, updates.transmitted)
    await db.commit()

    cursor = await db.execute("SELECT * FROM events WHERE id = ?", (event_id,))
    return event_for(authz, await cursor.fetchone())


@router.post("/{event_id}/decryption", response_model=Event)
async def attempt_decryption(
    event_id: str,
    attempt: DecryptionAttempt,
    authz: AuthzDep,
    db: aiosqlite.Connection = Depends(get_db),
):
    """Record a finished decryption minigame. A success returns the readable message."""
    await record_decryption(db, event_id, attempt.success)
    cursor = await db.execute("SELECT * FROM events WHERE id = ?", (event_id,))
    return event_for(authz, await cursor.fetchone())


@router.get("/feed/{ship_id}")
async def get_event_feed(
    authz: AuthzDep,
    ship_id: str,
    limit: int = Query(20, le=100),
    types: str | None = Query(None),
    transmitted: bool | None = Query(None),
    source: str | None = Query(None),
    db: aiosqlite.Connection = Depends(get_db),
):
    """Get event feed for a ship (optimized for polling). Players only see transmitted events."""
    if authz.is_player:
        transmitted = True
    query = "SELECT * FROM events WHERE ship_id = ? AND NOT cleared"
    params = [ship_id]

    if types:
        type_list = types.split(",")
        placeholders = ",".join("?" * len(type_list))
        query += f" AND type IN ({placeholders})"
        params.extend(type_list)

    if transmitted is not None:
        query += " AND transmitted = ?"
        params.append(1 if transmitted else 0)

    if source:
        query += " AND source = ?"
        params.append(source)

    query += " ORDER BY created_at DESC LIMIT ?"
    params.append(limit)

    cursor = await db.execute(query, params)
    rows = await cursor.fetchall()
    return [event_for(authz, row) for row in rows]
