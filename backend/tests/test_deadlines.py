"""Tests for the server loop that fires countdowns and expires tasks."""

import asyncio
import io
import json
import zipfile
from datetime import UTC, datetime, timedelta

import aiosqlite
import pytest

from app import database
from app.database import SCHEMA
from app.services.deadlines import deadline_loop, run_due
from app.services.live import broker


def ago(seconds: float) -> datetime:
    return datetime.now(UTC) - timedelta(seconds=seconds)


SERVER_START = timedelta(hours=1).total_seconds()


@pytest.fixture
async def reactor(client, ship):
    resp = await client.post(
        "/api/system-states",
        json={"id": "reactor", "ship_id": ship["id"], "name": "Reactor", "status": "operational", "value": 90},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


@pytest.fixture
async def meltdown(client, ship, reactor):
    """A scenario that takes the reactor critical."""
    resp = await client.post(
        "/api/scenarios",
        json={
            "ship_id": ship["id"],
            "name": "Meltdown",
            "actions": [{"type": "set_status", "target": "reactor", "value": "critical"}],
        },
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


async def running_timer(client, db, ship_id, *, end=5, **fields):
    """A started countdown whose time ran out `end` seconds ago."""
    resp = await client.post(
        "/api/timers", json={"ship_id": ship_id, "label": "Core Breach", "duration_seconds": 60, **fields}
    )
    assert resp.status_code == 200, resp.text
    timer = resp.json()
    await db.execute(
        "UPDATE timers SET paused_at = NULL, end_time = ? WHERE id = ?", (ago(end).isoformat(), timer["id"])
    )
    await db.commit()
    return timer


async def overdue_task(client, db, ship_id, *, end=5, **fields):
    resp = await client.post(
        "/api/tasks",
        json={
            "ship_id": ship_id,
            "title": "Vent plasma",
            "station": "engineering",
            "time_limit": 60,
            "on_expire": [{"type": "set_status", "target": "reactor", "value": "critical"}],
            **fields,
        },
    )
    assert resp.status_code == 200, resp.text
    task = resp.json()
    await db.execute("UPDATE tasks SET expires_at = ? WHERE id = ?", (ago(end).isoformat(), task["id"]))
    await db.commit()
    return task


async def reactor_status(client):
    return (await client.get("/api/system-states/reactor")).json()["status"]


async def events_of(client, ship_id, type_):
    return [e for e in (await client.get(f"/api/events?ship_id={ship_id}")).json() if e["type"] == type_]


class TestTimers:
    async def test_countdown_runs_its_scenario_once(self, client, db, ship, meltdown):
        timer = await running_timer(client, db, ship["id"], scenario_id=meltdown["id"])

        assert await run_due(db, ago(SERVER_START)) == 1
        assert await run_due(db, ago(SERVER_START)) == 0

        assert await reactor_status(client) == "critical"
        assert len(await events_of(client, ship["id"], "scenario_executed")) == 1
        assert len(await events_of(client, ship["id"], "timer_expired")) == 1
        # Kept, so the GM can reset and reuse it
        assert (await client.get(f"/api/timers/{timer['id']}")).json()["fired_at"]

    async def test_reset_arms_a_fired_timer_again(self, client, db, ship):
        timer = await running_timer(client, db, ship["id"])
        await run_due(db, ago(SERVER_START))

        reset = (await client.post(f"/api/timers/{timer['id']}/reset")).json()

        assert reset["fired_at"] is None

    @pytest.mark.parametrize(
        "why, sql",
        [
            ("paused", "UPDATE timers SET paused_at = end_time"),
            ("not due yet", "UPDATE timers SET end_time = '2999-01-01T00:00:00+00:00'"),
            ("set to ask first", "UPDATE timers SET auto_trigger = 0"),
        ],
    )
    async def test_does_not_fire(self, client, db, ship, meltdown, why, sql):
        await running_timer(client, db, ship["id"], scenario_id=meltdown["id"])
        await db.execute(sql)
        await db.commit()

        assert await run_due(db, ago(SERVER_START)) == 0, why
        assert await reactor_status(client) == "operational"

    async def test_time_that_ran_out_while_the_server_was_off_waits_for_the_gm(self, client, db, ship, meltdown):
        timer = await running_timer(client, db, ship["id"], end=60, scenario_id=meltdown["id"])

        assert await run_due(db, since=ago(30)) == 0
        assert await reactor_status(client) == "operational"

        # The GM can still trigger it by hand
        assert (await client.post(f"/api/timers/{timer['id']}/trigger")).json()["scenario_executed"] is True

    async def test_failed_scenario_is_reported_to_the_gm_only(self, client, db, ship, meltdown):
        await running_timer(client, db, ship["id"], scenario_id=meltdown["id"])
        await client.delete("/api/system-states/reactor")

        await run_due(db, ago(SERVER_START))

        [failure] = await events_of(client, ship["id"], "timer_scenario_failed")
        assert "Core Breach" in failure["message"]
        assert failure["transmitted"] is False

    @pytest.mark.parametrize(
        "fields, transmitted, message",
        [
            ({}, True, "Timer expired: Core Breach"),
            ({"gm_only": True}, False, "Timer expired: Core Breach"),
            ({"visible": False}, False, "Timer expired: Core Breach"),
            ({"display_preset": "time_only"}, True, "Timer expired"),
        ],
    )
    async def test_log_entry_tells_players_only_what_the_timer_showed(
        self, client, db, ship, fields, transmitted, message
    ):
        await running_timer(client, db, ship["id"], **fields)

        await run_due(db, ago(SERVER_START))

        [event] = await events_of(client, ship["id"], "timer_expired")
        assert (event["transmitted"], event["message"]) == (transmitted, message)
        assert "Core Breach" not in json.dumps(event["data"])


class TestTasks:
    async def test_overdue_task_expires_with_its_consequences(self, client, db, ship, reactor):
        task = await overdue_task(client, db, ship["id"])

        assert await run_due(db, ago(SERVER_START)) == 1

        assert (await client.get(f"/api/tasks/{task['id']}")).json()["status"] == "expired"
        assert await reactor_status(client) == "critical"

    async def test_task_that_ran_out_while_the_server_was_off_has_no_consequences(self, client, db, ship, reactor):
        task = await overdue_task(client, db, ship["id"], end=60)

        await run_due(db, since=ago(30))

        assert (await client.get(f"/api/tasks/{task['id']}")).json()["status"] == "expired"
        assert await reactor_status(client) == "operational"

    async def test_draft_clock_starts_when_players_can_see_it(self, client, db, ship, reactor):
        task = await overdue_task(client, db, ship["id"], visible=False)
        assert await run_due(db, ago(SERVER_START)) == 0

        shown = (await client.patch(f"/api/tasks/{task['id']}", json={"visible": True})).json()

        left = datetime.fromisoformat(shown["expires_at"]) - datetime.now(UTC)
        assert 55 < left.total_seconds() <= 60


async def test_imported_ship_keeps_the_time_that_was_left(client, db, ship, meltdown):
    """An export's end times are absolute; importing it later must not set everything off."""
    # Given a ship exported a day ago with 30 seconds left on a timer and a task
    await running_timer(client, db, ship["id"], end=-30, scenario_id=meltdown["id"])
    await overdue_task(client, db, ship["id"], end=-30)
    archive = (await client.get(f"/api/ships/{ship['id']}/export")).content
    a_day = timedelta(days=1)
    aged = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(archive)) as old, zipfile.ZipFile(aged, "w") as new:
        for name in old.namelist():
            body = old.read(name)
            if name == "manifest.json":
                manifest = json.loads(body)
                manifest["export_date"] = (datetime.fromisoformat(manifest["export_date"]) - a_day).isoformat()
                body = json.dumps(manifest)
            elif name == "ship.json":
                data = json.loads(body)
                for row, column in [(data["timers"][0], "end_time"), (data["tasks"][0], "expires_at")]:
                    row[column] = (datetime.fromisoformat(row[column]) - a_day).isoformat()
                body = json.dumps(data)
            new.writestr(name, body)

    # When it is imported today
    resp = await client.post(
        "/api/ships/import",
        data={"new_name": "Copy"},
        files={"file": ("ship.zip", aged.getvalue(), "application/zip")},
    )
    assert resp.status_code == 200, resp.text
    ship_id = resp.json()["ship"]["id"]

    # Then the timer is paused, and both still have about 30 seconds
    [timer] = (await client.get(f"/api/timers?ship_id={ship_id}")).json()
    [task] = (await client.get(f"/api/tasks?ship_id={ship_id}")).json()
    assert timer["paused_at"]
    timer_left = datetime.fromisoformat(timer["end_time"]) - datetime.fromisoformat(timer["paused_at"])
    assert 25 < timer_left.total_seconds() <= 31
    assert task["status"] == "pending"
    assert 25 < (datetime.fromisoformat(task["expires_at"]) - datetime.now(UTC)).total_seconds() <= 31


async def test_loop_fires_and_tells_open_screens(tmp_path, monkeypatch):
    path = tmp_path / "loop.db"
    monkeypatch.setattr(database, "DB_PATH", str(path))
    async with aiosqlite.connect(path) as db:
        await db.executescript(SCHEMA)
        await db.execute("INSERT INTO ships (id, name) VALUES ('s', 'Test')")
        loop = asyncio.create_task(deadline_loop(interval=0.01))
        await asyncio.sleep(0.05)
        version = broker.version
        await db.execute(
            "INSERT INTO timers (id, ship_id, label, end_time) VALUES ('t', 's', 'Jump', ?)", (ago(0).isoformat(),)
        )
        await db.commit()
        try:
            await asyncio.wait_for(broker.wait_for_change(version, 2), 3)
            [(fired_at,)] = await db.execute_fetchall("SELECT fired_at FROM timers")
        finally:
            loop.cancel()
            # Until it has closed its database. Otherwise the test can end first, and the
            # leftover connection fails whichever test is running when Python cleans it up
            await asyncio.wait([loop])
    assert fired_at
    assert broker.version == version + 1
