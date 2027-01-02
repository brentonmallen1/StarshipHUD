"""
Starship HUD Backend - FastAPI Application
"""

import asyncio
import logging
import sqlite3
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import Depends, FastAPI, Request
from fastapi.datastructures import Headers
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

# Import and include routers
from app.api import (
    assets,
    auth,
    cargo,
    cargo_bays,
    cargo_categories,
    cargo_placements,
    contacts,
    crew,
    events,
    game_sessions,
    holomap,
    incidents,
    live,
    panels,
    recap,
    scenarios,
    sector_map,
    sensor_contacts,
    ship_access,
    ship_transfer,
    ships,
    system_categories,
    system_states,
    tasks,
    theme,
    timers,
    turn_order,
    uploads,
    users,
)  # noqa: E402
from app.config import settings
from app.database import init_db
from app.services.auth import get_current_user, validate_secret_key
from app.services.authz import authorize_request
from app.services.deadlines import deadline_loop
from app.services.errors import ServiceError
from app.services.live import broker
from app.services.uploads import UploadsStaticFiles

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(name)s] %(levelname)s: %(message)s")
logger = logging.getLogger(__name__)


async def bootstrap_admin():
    """Create initial admin user if none exists."""
    import aiosqlite

    from app.database import DB_PATH
    from app.services.auth import generate_random_password, hash_password

    async with aiosqlite.connect(DB_PATH) as db:
        # Check if any users exist
        cursor = await db.execute("SELECT COUNT(*) FROM users")
        count = (await cursor.fetchone())[0]

        if count == 0 and settings.auth_enabled:
            from nanoid import generate as nanoid

            user_id = nanoid(size=21)
            username = settings.admin_username

            # Use configured password or generate random
            if settings.admin_password:
                password = settings.admin_password
                print(f"[bootstrap] Created admin user '{username}' with configured password")
            else:
                password = generate_random_password(16)
                print(f"[bootstrap] Created admin user '{username}' with temporary password: {password}")
                print("[bootstrap] Save this password - it won't be shown again!")

            password_hash = hash_password(password)

            # Bootstrapped admin doesn't require password change (they saw it in logs)
            await db.execute(
                """
                INSERT INTO users (id, username, display_name, password_hash, role,
                                  is_active, must_change_password)
                VALUES (?, ?, ?, ?, 'admin', 1, 0)
                """,
                (user_id, username, "Administrator", password_hash),
            )
            await db.commit()


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan handler."""
    # Startup
    validate_secret_key()
    await init_db()
    await bootstrap_admin()

    # Ensure uploads directory exists
    uploads_path = Path(settings.uploads_dir)
    uploads_path.mkdir(parents=True, exist_ok=True)

    deadlines = asyncio.create_task(deadline_loop())
    yield
    # Shutdown
    deadlines.cancel()
    with suppress(asyncio.CancelledError):
        await deadlines


app = FastAPI(
    title="Starship HUD API",
    description="Backend API for the Starship HUD tabletop campaign tool",
    version=settings.app_version,
    lifespan=lifespan,
)

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


MUTATING_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


def _is_api_mutation(scope) -> bool:
    return scope["type"] == "http" and scope["method"] in MUTATING_METHODS and scope["path"].startswith("/api/")


class SameOriginMiddleware:
    """Refuse changes sent by a page from another site.

    CORS only stops another site reading the answer; the change itself would still
    happen. Without login nothing else stands between any web page the GM opens and the
    ship. Clients that are not browsers send no Origin and are unaffected.

    Only host names are compared, because reverse proxies often drop the port from Host.
    X-Forwarded-Host covers proxies that replace Host; a page on another site cannot
    send it, since that needs a CORS permission it does not have.
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if _is_api_mutation(scope):
            headers = Headers(scope=scope)
            origin = headers.get("origin")
            if origin is not None and origin not in settings.cors_origins:
                hosts = [headers.get("host", ""), *headers.get("x-forwarded-host", "").split(",")]
                own_names = {urlsplit(f"//{host.strip()}").hostname for host in hosts}
                if (urlsplit(origin).hostname or origin) not in own_names:
                    logger.warning("Refused a change to %s sent from %s", scope["path"], origin)
                    detail = f"Changes from {origin} are not allowed; open the HUD at its own address"
                    await JSONResponse(status_code=403, content={"detail": detail})(scope, receive, send)
                    return
        await self.app(scope, receive, send)


class ChangeNotifyMiddleware:
    """Bump the live-update version after every successful API mutation.

    Pure ASGI (not BaseHTTPMiddleware) so the long-lived SSE stream passes
    through untouched.
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        # Logins and the regular reports of open screens change nothing that others show
        if not _is_api_mutation(scope) or scope["path"].startswith(("/api/auth/", "/api/live/")):
            await self.app(scope, receive, send)
            return

        status_code = 500

        async def send_wrapper(message):
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = message["status"]
            await send(message)

        await self.app(scope, receive, send_wrapper)
        if status_code < 400:
            broker.notify()


app.add_middleware(ChangeNotifyMiddleware)
app.add_middleware(SameOriginMiddleware)


@app.exception_handler(ServiceError)
async def service_error_handler(request: Request, exc: ServiceError):
    """Services raise domain errors; report them like HTTPException would."""
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})


@app.exception_handler(sqlite3.IntegrityError)
async def integrity_error_handler(request: Request, exc: sqlite3.IntegrityError):
    """
    The database's own rules are the last check on a request. Breaking one means the
    request was wrong (an unknown ship, a name in use), so say that instead of failing
    with a 500. The log keeps the original, in case it was our mistake after all.
    """
    logger.warning("%s %s broke a database rule: %s", request.method, request.url.path, exc)
    if exc.sqlite_errorname in ("SQLITE_CONSTRAINT_UNIQUE", "SQLITE_CONSTRAINT_PRIMARYKEY"):
        return JSONResponse(status_code=409, content={"detail": "A record with this name or ID already exists"})
    if exc.sqlite_errorname == "SQLITE_CONSTRAINT_FOREIGNKEY":
        detail = "The ship, or another record this refers to, does not exist"
    else:
        detail = "A field has a value that is not allowed"
    return JSONResponse(status_code=422, content={"detail": detail})


@app.get("/")
async def root():
    """Health check endpoint."""
    return {"status": "operational", "service": "starship-hud"}


@app.get("/api/health")
async def health():
    """Detailed health check."""
    return {
        "status": "operational",
        "version": settings.app_version,
        "database": "connected",
    }


# Auth endpoints, /, /api/health and theme (cookie-only, read by the login page)
# are public. users/ship_access do their own role checks; every domain router
# goes through authorize_request (401 for anonymous, per-ship role + player
# allowlist + visibility). With AUTH_ENABLED=false the caller is a mock admin.
_require_login = [Depends(get_current_user)]
_domain_auth = [Depends(authorize_request)]

app.include_router(auth.router, prefix="/api", tags=["auth"])
app.include_router(users.router, prefix="/api", tags=["users"], dependencies=_require_login)
app.include_router(theme.router, prefix="/api/theme", tags=["theme"])
app.include_router(ship_access.router, prefix="/api", tags=["ship_access"], dependencies=_require_login)

_DOMAIN_ROUTERS = [
    (ships.router, "/api/ships", "ships"),
    (ship_transfer.router, "/api/ships", "ship-transfer"),
    (panels.ships_router, "/api/ships", "panels"),
    (panels.router, "/api/panels", "panels"),
    (system_states.router, "/api/system-states", "system-states"),
    (system_categories.router, "/api/system-categories", "system-categories"),
    (events.router, "/api/events", "events"),
    (game_sessions.router, "/api/game-sessions", "game-sessions"),
    (recap.settings_router, "/api/recap-settings", "recap-settings"),
    (recap.requests_router, "/api/recap-requests", "recap-requests"),
    (scenarios.router, "/api/scenarios", "scenarios"),
    (contacts.router, "/api/contacts", "contacts"),
    (crew.router, "/api/crew", "crew"),
    (sensor_contacts.router, "/api/sensor-contacts", "sensor-contacts"),
    (tasks.router, "/api/tasks", "tasks"),
    (incidents.router, "/api/incidents", "incidents"),
    (assets.router, "/api/assets", "assets"),
    (cargo.router, "/api/cargo", "cargo"),
    (cargo_bays.router, "/api/cargo-bays", "cargo-bays"),
    (cargo_categories.router, "/api/cargo-categories", "cargo-categories"),
    (cargo_placements.router, "/api/cargo-placements", "cargo-placements"),
    (holomap.router, "/api/holomap", "holomap"),
    (sector_map.router, "/api/sector-maps", "sector-maps"),
    (timers.router, "/api/timers", "timers"),
    (turn_order.router, "/api/turn-order", "turn-order"),
    (uploads.router, "/api/uploads/widget-assets", "uploads"),
    (live.router, "/api/live", "live"),
]
for _router, _prefix, _tag in _DOMAIN_ROUTERS:
    app.include_router(_router, prefix=_prefix, tags=[_tag], dependencies=_domain_auth)

# Static file serving for uploads (ensure directory exists first)
_uploads_path = Path(settings.uploads_dir)
_uploads_path.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", UploadsStaticFiles(directory=str(_uploads_path)), name="uploads")
