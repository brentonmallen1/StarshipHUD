"""
Tests for production database connection setup.

conftest.py builds its own in-memory connection, so these exercise the real
get_db() against a temporary file to make sure pragmas are applied.
"""

import aiosqlite

from app import database
from app.database import SCHEMA


async def _open_via_get_db(monkeypatch, path):
    monkeypatch.setattr(database, "DB_PATH", str(path))
    gen = database.get_db()
    db = await gen.__anext__()
    return gen, db


async def test_get_db_enables_foreign_keys(monkeypatch, tmp_path):
    gen, db = await _open_via_get_db(monkeypatch, tmp_path / "test.db")
    try:
        cursor = await db.execute("PRAGMA foreign_keys")
        assert (await cursor.fetchone())[0] == 1
    finally:
        await gen.aclose()


async def test_get_db_cascades_ship_delete(monkeypatch, tmp_path):
    path = tmp_path / "test.db"
    async with aiosqlite.connect(path) as setup:
        await setup.executescript(SCHEMA)
        await setup.execute("INSERT INTO ships (id, name) VALUES ('s1', 'Test')")
        await setup.execute(
            "INSERT INTO system_states (id, ship_id, name) VALUES ('sys1', 's1', 'Reactor')"
        )
        await setup.commit()

    gen, db = await _open_via_get_db(monkeypatch, path)
    try:
        await db.execute("DELETE FROM ships WHERE id = 's1'")
        await db.commit()
        cursor = await db.execute("SELECT COUNT(*) FROM system_states")
        assert (await cursor.fetchone())[0] == 0
    finally:
        await gen.aclose()


class TestRulesTheDatabaseEnforces:
    """A request that breaks a database rule gets a reason, not a 500."""

    async def test_unknown_ship(self, client):
        resp = await client.post("/api/contacts", json={"ship_id": "nope", "name": "Vex"})
        assert resp.status_code == 422
        assert "does not exist" in resp.json()["detail"]

    async def test_name_in_use(self, client, ship):
        system = {"id": "reactor", "ship_id": ship["id"], "name": "Reactor"}
        assert (await client.post("/api/system-states", json=system)).status_code == 200
        resp = await client.post("/api/system-states", json=system)
        assert resp.status_code == 409

    async def test_value_not_allowed(self, client, ship):
        task = await client.post("/api/tasks", json={"ship_id": ship["id"], "title": "T", "station": "ops"})
        resp = await client.patch(f"/api/tasks/{task.json()['id']}", json={"status": "bogus"})
        assert resp.status_code == 422


class TestDeletingLinkedRecords:
    async def test_contact_with_a_sensor_contact(self, client, ship):
        contact = (await client.post("/api/contacts", json={"ship_id": ship["id"], "name": "Vex"})).json()
        sensor = (
            await client.post(
                "/api/sensor-contacts",
                json={"ship_id": ship["id"], "label": "Ghost", "contact_id": contact["id"]},
            )
        ).json()
        assert sensor["contact_id"] == contact["id"]
        assert (await client.delete(f"/api/contacts/{contact['id']}")).status_code == 200
        assert (await client.get(f"/api/sensor-contacts/{sensor['id']}")).json()["contact_id"] is None

    async def test_incident_with_a_task(self, client, ship):
        incident = (
            await client.post("/api/incidents", json={"ship_id": ship["id"], "name": "Fire", "severity": "major"})
        ).json()
        task = (
            await client.post(
                "/api/tasks",
                json={"ship_id": ship["id"], "title": "T", "station": "ops", "incident_id": incident["id"]},
            )
        ).json()
        assert (await client.delete(f"/api/incidents/{incident['id']}")).status_code == 200
        assert (await client.get(f"/api/tasks/{task['id']}")).json()["incident_id"] is None
