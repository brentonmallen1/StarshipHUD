"""
Session API endpoints: start and end an evening of play, write its recap, share it.
"""

import aiosqlite
from fastapi import APIRouter, Depends, Query

from app.api.events import parse_event
from app.database import get_db
from app.models.event import Event
from app.models.game_session import GameSession, GameSessionCreate, GameSessionUpdate, Highlights
from app.models.recap import RecapPreview, RecapRequest
from app.services import game_sessions as service
from app.services import recap_drafts
from app.services.authz import AuthzDep

router = APIRouter()


@router.get("", response_model=list[GameSession])
async def list_sessions(authz: AuthzDep, ship_id: str = Query(), db: aiosqlite.Connection = Depends(get_db)):
    """A ship's sessions, newest first. Players get the campaign log: only those with a shared recap."""
    return await service.list_for_ship(db, ship_id, shared_only=authz.is_player)


@router.get("/highlights", response_model=Highlights)
async def get_campaign_highlights(authz: AuthzDep, ship_id: str = Query(), db: aiosqlite.Connection = Depends(get_db)):
    """The highlights of the whole campaign. Players get those of the sessions they can see."""
    return await service.campaign_highlights(db, ship_id, shared_only=authz.is_player)


@router.get("/{session_id}", response_model=GameSession)
async def get_session(session_id: str, db: aiosqlite.Connection = Depends(get_db)):
    """Get a session by ID."""
    return await service.get(db, session_id)


@router.get("/{session_id}/events", response_model=list[Event])
async def list_session_events(session_id: str, db: aiosqlite.Connection = Depends(get_db)):
    """What the ship log holds of a session, oldest first, for the GM to write the recap from."""
    return [parse_event(row) for row in await service.events_during(db, await service.get(db, session_id))]


@router.post("", response_model=GameSession)
async def start_session(body: GameSessionCreate, db: aiosqlite.Connection = Depends(get_db)):
    """Start a session. A ship has one running session at a time."""
    session = await service.start(db, body.ship_id, body.title)
    await db.commit()
    return session


@router.post("/{session_id}/end", response_model=GameSession)
async def end_session(session_id: str, db: aiosqlite.Connection = Depends(get_db)):
    """End a session."""
    session = await service.end(db, session_id)
    await db.commit()
    return session


@router.post("/{session_id}/share", response_model=GameSession)
async def share_recap(session_id: str, db: aiosqlite.Connection = Depends(get_db)):
    """Show the recap to players."""
    session = await service.share(db, session_id)
    await db.commit()
    return session


@router.delete("/{session_id}/share", response_model=GameSession)
async def unshare_recap(session_id: str, db: aiosqlite.Connection = Depends(get_db)):
    """Hide the recap from players again."""
    session = await service.unshare(db, session_id)
    await db.commit()
    return session


@router.get("/{session_id}/draft", response_model=RecapPreview)
async def preview_draft(session_id: str, db: aiosqlite.Connection = Depends(get_db)):
    """Exactly what a draft request would send. Sends nothing."""
    return await recap_drafts.preview(db, session_id)


@router.post("/{session_id}/draft", response_model=RecapRequest)
async def draft_recap(session_id: str, authz: AuthzDep, db: aiosqlite.Connection = Depends(get_db)):
    """Ask the language model for a draft. The recap itself doesn't change: the GM decides what to use."""
    return await recap_drafts.draft(db, session_id, authz.user["username"])


@router.patch("/{session_id}", response_model=GameSession)
async def update_session(session_id: str, body: GameSessionUpdate, db: aiosqlite.Connection = Depends(get_db)):
    """Change the title or the recap. Players see changes to a shared recap at once."""
    session = await service.update(db, session_id, body.model_dump(exclude_unset=True))
    await db.commit()
    return session


@router.delete("/{session_id}")
async def delete_session(session_id: str, db: aiosqlite.Connection = Depends(get_db)):
    """Delete a session and its recap. The ship log stays."""
    await service.delete(db, session_id)
    await db.commit()
    return {"deleted": True}
