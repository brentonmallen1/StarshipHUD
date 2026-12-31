"""
API endpoints for the optional language model: its settings (admins), and the record of what was sent (GMs).
"""

import aiosqlite
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.database import get_db
from app.models.recap import RecapRequest, RecapSettings, RecapSettingsUpdate
from app.services import recap_drafts as service
from app.services.authz import AuthzDep, require_admin

settings_router = APIRouter(dependencies=[Depends(require_admin)])
requests_router = APIRouter()


@settings_router.get("", response_model=RecapSettings)
async def get_settings(db: aiosqlite.Connection = Depends(get_db)):
    """The settings, without the key."""
    return service.public_settings(await service.settings_row(db))


@settings_router.patch("", response_model=RecapSettings)
async def update_settings(body: RecapSettingsUpdate, db: aiosqlite.Connection = Depends(get_db)):
    """Change settings. A null prompt restores the default. Another server clears the key."""
    row = await service.update_settings(db, body.model_dump(exclude_unset=True))
    await db.commit()
    return service.public_settings(row)


@settings_router.post("/test", response_model=RecapRequest)
async def test_connection(authz: AuthzDep, db: aiosqlite.Connection = Depends(get_db)):
    """Ask the model for one word. 502 with the reason if it doesn't answer."""
    return await service.test_connection(db, authz.user["username"])


@settings_router.get("/models", response_model=list[str])
async def list_models(db: aiosqlite.Connection = Depends(get_db)):
    """The models that the saved server offers. 502 with the reason if it doesn't say."""
    return await service.list_models(db)


@requests_router.get("", response_model=list[RecapRequest])
async def list_requests(
    authz: AuthzDep,
    ship_id: str | None = Query(None),
    session_id: str | None = Query(None),
    limit: int = Query(50, le=200),
    db: aiosqlite.Connection = Depends(get_db),
):
    """What was sent and what came back, failed requests too. Only an admin may list every ship's."""
    if ship_id is None and not authz.is_admin:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "ship_id is required")
    return await service.list_requests(db, ship_id, session_id, limit)
