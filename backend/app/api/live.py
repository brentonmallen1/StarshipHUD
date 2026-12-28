"""
Live update stream (server-sent events), and the list of open player screens.
"""

import asyncio
from collections.abc import AsyncIterator

import aiosqlite
from fastapi import APIRouter, Depends, Path, Request
from fastapi.responses import StreamingResponse

from app.config import settings
from app.database import get_db
from app.models.screen import OpenScreen, ScreenReport
from app.services import screens
from app.services.authz import AuthzDep
from app.services.live import broker

router = APIRouter()

KEEPALIVE_SECONDS = 15.0
# Batch bursts (e.g. a GM dragging a slider) into a single refetch
COALESCE_SECONDS = 0.25


async def change_events(request: Request) -> AsyncIterator[str]:
    yield "retry: 3000\n\n"
    seen = broker.version
    while not await request.is_disconnected():
        if await broker.wait_for_change(seen, KEEPALIVE_SECONDS):
            await asyncio.sleep(COALESCE_SECONDS)
            seen = broker.version
            yield f"event: change\ndata: {seen}\n\n"
        else:
            # A named event, not a comment: browsers hide comments from scripts, and
            # the client needs to see silence to notice a dead connection
            yield "event: keepalive\ndata: {}\n\n"


@router.get("/{ship_id}")
async def stream_ship_changes(ship_id: str, request: Request, authz: AuthzDep):
    """Notify the client whenever data changes so it can refetch.

    Authorization (ship access) is enforced by the router dependency; the
    stream itself carries no data, only a change counter.
    """
    return StreamingResponse(
        change_events(request),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.put("/{ship_id}/screens/{screen_id}")
async def report_screen(
    ship_id: str, report: ScreenReport, authz: AuthzDep, screen_id: str = Path(max_length=64)
) -> dict[str, bool]:
    """A player's screen reports that it is open. With logins on, the account names the player."""
    # A browser learns its role on this ship a moment late, and may report a GM until then
    if settings.auth_enabled and authz.is_gm:
        return {"reported": False}
    name = authz.user["display_name"] if settings.auth_enabled else (report.name or "").strip()
    screens.report(ship_id, screen_id, name or None, report.panel_slug)
    return {"reported": True}


@router.get("/{ship_id}/screens", response_model=list[OpenScreen])
async def list_screens(ship_id: str, db: aiosqlite.Connection = Depends(get_db)) -> list[OpenScreen]:
    """Player screens open now, for the GM."""
    cursor = await db.execute("SELECT slug, name FROM panels WHERE ship_id = ?", (ship_id,))
    panels = {row["slug"]: row["name"] for row in await cursor.fetchall()}
    return [
        OpenScreen(id=screen.id, name=screen.name, panel_name=panels.get(screen.panel_slug))
        for screen in screens.open_screens(ship_id)
    ]
