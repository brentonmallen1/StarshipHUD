"""
Turn order API endpoints: who acts when, and whose turn it is.
"""

import aiosqlite
from fastapi import APIRouter, Depends, Query

from app.database import get_db
from app.models.turn_order import (
    TurnEntriesCreate,
    TurnEntryUpdate,
    TurnModeUpdate,
    TurnOrder,
    TurnOrderReorder,
    TurnPosition,
)
from app.services import turn_order as service
from app.services.authz import AuthzDep

router = APIRouter()


async def _saved(db: aiosqlite.Connection, ship_id: str) -> TurnOrder:
    await db.commit()
    return await service.get(db, ship_id, for_players=False)


@router.get("/{ship_id}", response_model=TurnOrder)
async def get_turn_order(
    ship_id: str, authz: AuthzDep, visible_only: bool = Query(False), db: aiosqlite.Connection = Depends(get_db)
):
    """The turn order. Players always get what players may see, whatever the parameter says."""
    return await service.get(db, ship_id, for_players=visible_only or authz.is_player)


@router.patch("/{ship_id}", response_model=TurnOrder)
async def set_turn_mode(ship_id: str, body: TurnModeUpdate, db: aiosqlite.Connection = Depends(get_db)):
    """Activate or deactivate turn mode."""
    await service.set_active(db, ship_id, body.active)
    return await _saved(db, ship_id)


@router.post("/{ship_id}/next", response_model=TurnOrder)
async def next_turn(ship_id: str, body: TurnPosition, db: aiosqlite.Connection = Depends(get_db)):
    """End the turn that the GM's screen shows."""
    await service.step(db, ship_id, body)
    return await _saved(db, ship_id)


@router.post("/{ship_id}/previous", response_model=TurnOrder)
async def previous_turn(ship_id: str, body: TurnPosition, db: aiosqlite.Connection = Depends(get_db)):
    """Go back one turn."""
    await service.step(db, ship_id, body, back=True)
    return await _saved(db, ship_id)


@router.post("/{ship_id}/restart", response_model=TurnOrder)
async def restart(ship_id: str, db: aiosqlite.Connection = Depends(get_db)):
    """Start over at the first entry of round 1."""
    await service.restart(db, ship_id)
    return await _saved(db, ship_id)


@router.post("/{ship_id}/reorder", response_model=TurnOrder)
async def reorder(ship_id: str, body: TurnOrderReorder, db: aiosqlite.Connection = Depends(get_db)):
    """Put the entries in a new order."""
    await service.reorder(db, ship_id, body.entry_ids)
    return await _saved(db, ship_id)


@router.post("/{ship_id}/entries", response_model=TurnOrder)
async def add_entries(ship_id: str, body: TurnEntriesCreate, db: aiosqlite.Connection = Depends(get_db)):
    """Add to the end of the order."""
    await service.add(db, ship_id, body.entries)
    return await _saved(db, ship_id)


@router.patch("/{ship_id}/entries/{entry_id}", response_model=TurnOrder)
async def update_entry(
    ship_id: str, entry_id: str, body: TurnEntryUpdate, db: aiosqlite.Connection = Depends(get_db)
):
    """Show an entry to players, or hide it."""
    await service.set_hidden(db, ship_id, entry_id, body.hidden)
    return await _saved(db, ship_id)


@router.delete("/{ship_id}/entries/{entry_id}", response_model=TurnOrder)
async def remove_entry(ship_id: str, entry_id: str, db: aiosqlite.Connection = Depends(get_db)):
    """Take an entry out of the order."""
    await service.remove(db, ship_id, entry_id)
    return await _saved(db, ship_id)


@router.delete("/{ship_id}/entries", response_model=TurnOrder)
async def remove_all(ship_id: str, db: aiosqlite.Connection = Depends(get_db)):
    """Empty the order and end turn mode."""
    await service.clear(db, ship_id)
    return await _saved(db, ship_id)
