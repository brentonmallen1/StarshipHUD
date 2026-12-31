"""Highlights of a session (app/services/highlights.py)."""

import json
from datetime import datetime, timedelta

import pytest

from app.services import highlights as service
from app.services.events import emit_event
from tests.test_game_sessions import PLAYER, start

EMPTY = {"shots_by_weapon": {}, "closest_call": None, "longest_red_alert": 0}


async def ok(call):
    resp = await call
    assert resp.status_code == 200, resp.text
    return resp.json()


@pytest.fixture
async def play(client, ship):
    """Makes the ship's systems and a weapon, and returns helpers that play through the API."""
    sid = ship["id"]

    class Play:
        systems = {}

        async def system(self, name, status):
            await ok(client.patch(f"/api/system-states/{self.systems[name]}", json={"status": status}))

        async def end(self, session):
            return (await ok(client.post(f"/api/game-sessions/{session['id']}/end")))["highlights"]

    for name in ("Reactor", "Shields"):
        body = {"id": f"{sid}_{name}", "ship_id": sid, "name": name, "status": "operational", "value": 90}
        Play.systems[name] = (await ok(client.post("/api/system-states", json=body)))["id"]
    weapon = {"ship_id": sid, "name": "Railgun", "asset_type": "railgun", "is_armed": True}
    Play.weapon = (await ok(client.post("/api/assets", json=weapon)))["id"]
    return Play()


async def test_a_played_session_is_counted_when_it_ends(client, ship, play):
    # Given damage from before the session
    await play.system("Shields", "critical")
    session = await start(client, ship)
    assert session["highlights"] is None
    # When the crew plays
    for _ in range(3):
        await ok(client.post(f"/api/assets/{play.weapon}/fire"))
    for status in ("degraded", "critical", "operational", "compromised"):
        await play.system("Reactor", status)
    await play.system("Shields", "destroyed")
    # Then a repair doesn't take a close call back, and a lost system isn't one
    expected = {
        "shots_by_weapon": {"Railgun": 3},
        "closest_call": {"system": "Reactor", "status": "critical"},
        "longest_red_alert": 0,
    }
    assert await play.end(session) == expected


async def test_clearing_the_alert_feed_loses_nothing(client, ship, db, play):
    session = await start(client, ship)
    await play.system("Reactor", "critical")
    for event in await ok(client.get("/api/events", params={"ship_id": ship["id"]}, headers=PLAYER)):
        if event["type"] == "status_change":
            await ok(client.post(f"/api/events/{event['id']}/clear", headers=PLAYER))
    # Nor does deleting the system
    await ok(client.delete(f"/api/system-states/{play.systems['Reactor']}"))
    assert (await play.end(session))["closest_call"] == {"system": "Reactor", "status": "critical"}


async def test_of_two_equal_calls_the_first_one_stays(client, ship, play):
    session = await start(client, ship)
    await play.system("Shields", "critical")
    await play.system("Reactor", "critical")
    assert (await play.end(session))["closest_call"] == {"system": "Shields", "status": "critical"}


async def test_the_condition_at_the_start_is_remembered(client, ship, db):
    posture = f"/api/ships/{ship['id']}/posture"
    await ok(client.patch(posture, params={"posture": "red"}))
    session = await start(client, ship)
    cursor = await db.execute("SELECT posture_at_start FROM game_sessions WHERE id = ?", (session["id"],))
    assert (await cursor.fetchone())[0] == "red"


async def test_a_system_lost_step_by_step_is_not_a_close_call(client, ship, play):
    session = await start(client, ship)
    for status in ("critical", "destroyed"):
        await play.system("Reactor", status)
    await play.system("Shields", "degraded")
    assert (await play.end(session))["closest_call"] == {"system": "Shields", "status": "degraded"}


async def test_a_healthy_system_is_not_a_close_call(client, ship, play):
    await play.system("Reactor", "optimal")
    session = await start(client, ship)
    await play.system("Reactor", "operational")
    assert await play.end(session) == EMPTY


async def test_switching_a_system_off_is_not_damage(client, ship, play):
    session = await start(client, ship)
    await play.system("Reactor", "offline")
    await play.system("Reactor", "critical")
    assert await play.end(session) == EMPTY


async def test_nothing_the_gm_kept_back_is_counted(client, ship, db, play):
    session = await start(client, ship)
    changes = {"status": {"from": "operational", "to": "critical"}}
    # The ship is on red alert, but the log says so only to the GM
    await db.execute("UPDATE posture_state SET posture = 'red' WHERE ship_id = ?", (ship["id"],))
    for type, data in [
        ("weapon_fired", {"asset_name": "Secret gun"}),
        ("status_change", {"system_name": "Reactor", "changes": changes}),
        ("posture_change", {"posture": "red"}),
    ]:
        await emit_event(db, ship["id"], type, "Hidden", data=data, transmitted=False)
    assert await play.end(session) == EMPTY


def red_alert(posture_at_start, events):
    """Minutes counted for a session of an hour, with posture changes at the given minutes."""
    began = datetime.fromisoformat("2026-01-01T20:00:00+00:00")
    at = lambda minute: (began + timedelta(minutes=minute)).isoformat()  # noqa: E731
    rows = [
        {"type": "posture_change", "data": json.dumps({"posture": p}), "transmitted": 1, "created_at": at(minute)}
        for minute, p in events
    ]
    session = {"posture_at_start": posture_at_start, "started_at": at(0), "ended_at": at(60)}
    return service.count(session, rows).longest_red_alert / 60


@pytest.mark.parametrize(("posture_at_start", "events", "minutes"), [
    ("green", [], 0),
    ("red", [], 60),  # the whole session
    ("green", [(10, "red"), (15, "green"), (20, "red"), (45, "yellow")], 25),  # the longest one
    ("green", [(10, "red"), (20, "red"), (30, "green")], 20),  # set twice is one alert
    ("green", [(50, "red")], 10),  # still on at the end
    ("red", [(12, "green")], 12),  # on since before the session
])
def test_longest_red_alert(posture_at_start, events, minutes):
    assert red_alert(posture_at_start, events) == minutes
