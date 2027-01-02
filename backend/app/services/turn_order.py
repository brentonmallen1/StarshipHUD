"""
Turn order: who acts when. It only keeps the order; it holds no game rules.

Functions never commit: callers commit together with the change.
"""

import uuid

import aiosqlite

from app.models.turn_order import TurnEntry, TurnEntryCreate, TurnOrder, TurnPosition
from app.services.errors import ConflictError, NotFoundError
from app.services.events import emit_event


async def get(db: aiosqlite.Connection, ship_id: str, *, for_players: bool) -> TurnOrder:
    """The order as the GM or the players may see it. Players get nothing at all while turn mode is off."""
    cursor = await db.execute("SELECT active, round, current_id FROM turn_order WHERE ship_id = ?", (ship_id,))
    state = await cursor.fetchone()
    active, round_, current_id = (bool(state[0]), state[1], state[2]) if state else (False, 1, None)
    if for_players and not active:
        return TurnOrder(active=False, round=1, current_id=None, entries=[])
    cursor = await db.execute(
        "SELECT id, name, side, hidden FROM turn_entries WHERE ship_id = ? ORDER BY position", (ship_id,)
    )
    entries, acted = [], current_id is not None
    for row in await cursor.fetchall():
        acted = acted and row["id"] != current_id
        entries.append(TurnEntry(**dict(row), acted=acted))
    if for_players:
        entries = [entry for entry in entries if not entry.hidden]
        if all(entry.id != current_id for entry in entries):
            current_id = None
    return TurnOrder(active=active, round=round_, current_id=current_id, entries=entries)


async def _save(db: aiosqlite.Connection, ship_id: str, active: bool, round_: int, current_id: str | None) -> None:
    await db.execute(
        """
        INSERT INTO turn_order (ship_id, active, round, current_id) VALUES (?, ?, ?, ?)
        ON CONFLICT(ship_id) DO UPDATE
        SET active = excluded.active, round = excluded.round, current_id = excluded.current_id
        """,
        (ship_id, active, round_, current_id),
    )


def _following(order: TurnOrder) -> tuple[str | None, int]:
    """Who acts after the current entry, and in which round."""
    ids = [entry.id for entry in order.entries]
    if order.current_id not in ids:
        return (ids[0] if ids else None), order.round
    at = ids.index(order.current_id) + 1
    return (ids[at], order.round) if at < len(ids) else (ids[0], order.round + 1)


def _preceding(order: TurnOrder) -> tuple[str | None, int]:
    """Who acted before the current entry. The first turn of the first round has nothing before it."""
    ids = [entry.id for entry in order.entries]
    at = ids.index(order.current_id) if order.current_id in ids else 0
    if at > 0:
        return ids[at - 1], order.round
    return (ids[-1], order.round - 1) if order.round > 1 else (order.current_id, order.round)


async def set_active(db: aiosqlite.Connection, ship_id: str, active: bool) -> None:
    """Turn mode on or off. The place in the order stays, so a wrong click costs nothing."""
    order = await get(db, ship_id, for_players=False)
    if order.active == active:
        return
    await _save(db, ship_id, active, order.round, order.current_id)
    await emit_event(
        db, ship_id, "turn_mode", "Turn order started" if active else "Turn order ended", data={"active": active}
    )


async def step(db: aiosqlite.Connection, ship_id: str, seen: TurnPosition, *, back: bool = False) -> None:
    """Move one turn on or back, unless the turn has already moved since the GM's screen showed it."""
    order = await get(db, ship_id, for_players=False)
    current_id, round_ = _preceding(order) if back else _following(order)
    await db.execute(
        "UPDATE turn_order SET current_id = ?, round = ? WHERE ship_id = ? AND current_id = ? AND round = ?",
        (current_id, round_, ship_id, seen.current_id, seen.round),
    )


async def restart(db: aiosqlite.Connection, ship_id: str) -> None:
    """Back to the first entry of round 1."""
    order = await get(db, ship_id, for_players=False)
    await _save(db, ship_id, order.active, 1, order.entries[0].id if order.entries else None)


async def add(db: aiosqlite.Connection, ship_id: str, entries: list[TurnEntryCreate]) -> None:
    """Add to the end of the order."""
    for entry in entries:
        await db.execute(
            """
            INSERT INTO turn_entries (id, ship_id, name, side, hidden, position)
            SELECT ?, ?, ?, ?, ?, COALESCE(MAX(position) + 1, 0) FROM turn_entries WHERE ship_id = ?
            """,
            (str(uuid.uuid4()), ship_id, entry.name, entry.side.value, entry.hidden, ship_id),
        )
    order = await get(db, ship_id, for_players=False)
    if order.current_id is None:
        await _save(db, ship_id, order.active, order.round, order.entries[0].id)


async def set_hidden(db: aiosqlite.Connection, ship_id: str, entry_id: str, hidden: bool) -> None:
    """Hide an entry from players, or show it."""
    cursor = await db.execute(
        "UPDATE turn_entries SET hidden = ? WHERE id = ? AND ship_id = ?", (hidden, entry_id, ship_id)
    )
    if not cursor.rowcount:
        raise NotFoundError("Turn entry not found")


async def remove(db: aiosqlite.Connection, ship_id: str, entry_id: str) -> None:
    """Take an entry out. If it was acting, the turn goes to the one after it."""
    order = await get(db, ship_id, for_players=False)
    if len(order.entries) == 1 and order.entries[0].id == entry_id:
        return await clear(db, ship_id)
    if order.current_id == entry_id:
        current_id, round_ = _following(order)
        await _save(db, ship_id, order.active, round_, current_id)
    cursor = await db.execute("DELETE FROM turn_entries WHERE id = ? AND ship_id = ?", (entry_id, ship_id))
    if not cursor.rowcount:
        raise NotFoundError("Turn entry not found")


async def clear(db: aiosqlite.Connection, ship_id: str) -> None:
    """Empty the order for the next time, which also ends turn mode."""
    await set_active(db, ship_id, False)
    await _save(db, ship_id, False, 1, None)
    await db.execute("DELETE FROM turn_entries WHERE ship_id = ?", (ship_id,))


async def reorder(db: aiosqlite.Connection, ship_id: str, entry_ids: list[str]) -> None:
    """Put the entries in a new order. Whoever is acting keeps the turn."""
    order = await get(db, ship_id, for_players=False)
    if sorted(entry_ids) != sorted(entry.id for entry in order.entries):
        raise ConflictError("The turn order has changed. Try again.")
    await db.executemany(
        "UPDATE turn_entries SET position = ? WHERE id = ?",
        [(position, entry_id) for position, entry_id in enumerate(entry_ids)],
    )
