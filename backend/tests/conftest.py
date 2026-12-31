"""
Shared test fixtures for the Starship HUD backend.

Uses an in-memory SQLite database and httpx AsyncClient for testing.
"""

import aiosqlite
import pytest
from httpx import ASGITransport, AsyncClient

from app import database
from app.config import settings
from app.database import SCHEMA, get_db
from app.main import app
from app.services import scenario_timeline, screens

# Fixed signing key so tests never generate/persist one in the data directory.
settings.secret_key = "test-secret-key-0123456789abcdef0123456789"


@pytest.fixture(autouse=True)
def nothing_left_in_memory():
    """Running scenarios and open screens live in memory, so one test's would reach the next."""
    yield
    scenario_timeline.clear()
    screens.clear()


@pytest.fixture(autouse=True)
def uploads_dir(tmp_path, monkeypatch):
    """A folder of its own for each test's files: a ship from a starter brings its deck plans."""
    uploads = tmp_path / "uploads"
    uploads.mkdir()
    monkeypatch.setattr(settings, "uploads_dir", str(uploads))
    return uploads


@pytest.fixture
async def db():
    """Provide an in-memory SQLite database with schema applied."""
    conn = await aiosqlite.connect(":memory:")
    conn.row_factory = aiosqlite.Row
    await conn.execute("PRAGMA foreign_keys = ON")
    await conn.executescript(SCHEMA)
    await conn.commit()
    try:
        yield conn
    finally:
        await conn.close()


@pytest.fixture
async def client(db):
    """Provide an httpx AsyncClient wired to the FastAPI app with test DB."""

    async def _override_get_db():
        yield db

    app.dependency_overrides[get_db] = _override_get_db

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac

    app.dependency_overrides.clear()


@pytest.fixture
async def concurrent_client(tmp_path, monkeypatch):
    """A client whose requests each open their own database connection, as in production.

    Use it for races: the shared connection in ``client`` puts simultaneous requests
    in one transaction, which hides or invents problems.
    """
    monkeypatch.setattr(database, "DB_PATH", str(tmp_path / "test.db"))
    async with aiosqlite.connect(database.DB_PATH) as conn:
        await conn.execute("PRAGMA journal_mode = WAL")
        await conn.executescript(SCHEMA)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


@pytest.fixture
async def ship(client):
    """Create a blank test ship and return its JSON representation."""
    resp = await client.post(
        "/api/ships",
        json={
            "name": "Test Ship",
            "ship_class": "Test Class",
            "registry": "TST-001",
        },
    )
    assert resp.status_code == 200
    return resp.json()


@pytest.fixture
async def seeded_ship(client):
    """Create a test ship from the Explorer starter."""
    resp = await client.post(
        "/api/ships",
        json={
            "name": "Seeded Ship",
            "ship_class": "Explorer",
            "registry": "SED-001",
            "starter": "explorer",
        },
    )
    assert resp.status_code == 200
    return resp.json()
