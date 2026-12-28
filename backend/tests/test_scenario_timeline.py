"""Tests for timed scenarios: steps separated by waits."""

import asyncio
import sqlite3
from datetime import UTC, datetime, timedelta

import aiosqlite
import pytest

from app import database
from app.services import scenario_engine, scenario_timeline
from app.services.deadlines import deadline_loop
from app.services.scenario_engine import run_due_steps
from tests.test_scenario_undo import rows, runs, undo_last
from tests.test_scenarios import create_scenario, create_system


def wait(seconds):
    return {"type": "wait", "value": seconds}


def log(message):
    return {"type": "emit_event", "data": {"message": message}}


def set_value(value):
    return {"type": "set_value", "target": "hull", "value": value}


async def start(client, ship_id, *actions, name="Ambush"):
    scenario = await create_scenario(client, ship_id, name, list(actions))
    return await client.post(f"/api/scenarios/{scenario['id']}/execute")


async def running(client, ship_id):
    resp = await client.get(f"/api/scenarios/running?ship_id={ship_id}")
    assert resp.status_code == 200, resp.text
    return resp.json()


async def stop(client, ship_id, run_id):
    return await client.post(f"/api/scenarios/running/{run_id}/stop?ship_id={ship_id}")


def pass_time(seconds):
    """Move every running scenario back, as if this much time went by."""
    for run in scenario_timeline._runs.values():
        run.started_at -= timedelta(seconds=seconds)


async def messages(client, ship_id, type_="scenario_event"):
    events = (await client.get(f"/api/events?ship_id={ship_id}")).json()
    return [e["message"] for e in reversed(events) if e["type"] == type_]


async def hull(client):
    return (await client.get("/api/system-states/hull")).json()["value"]


@pytest.fixture
async def sid(client, ship):
    await create_system(client, ship["id"], "hull", "Hull", value=90, status="operational")
    return ship["id"]


async def test_steps_run_when_their_waits_are_over(client, db, sid):
    # Given a scenario with two waits
    resp = await start(client, sid, log("one"), wait(5), log("two"), set_value(45), wait(30), log("three"))

    # Then only the first step ran
    assert resp.status_code == 200, resp.text
    assert resp.json()["steps_to_come"] == 2
    assert resp.json()["actions_executed"] == 1
    assert await run_due_steps(db) is False
    assert await messages(client, sid) == ["one"]

    # When the first wait is over, its whole step runs and the later one doesn't
    pass_time(5)
    assert await run_due_steps(db) is True
    assert await messages(client, sid) == ["one", "two"]
    assert await hull(client) == 45

    # And the second wait counts from the end of the first
    pass_time(29)
    assert await run_due_steps(db) is False
    pass_time(1)
    assert await run_due_steps(db) is True
    assert await messages(client, sid) == ["one", "two", "three"]
    assert await running(client, sid) == []
    assert scenario_timeline._runs == {}


async def test_running_scenario_tells_what_happens_when(client, db, sid):
    await create_system(client, sid, "grid", "Power Grid", value=40, max_value=50)
    await start(
        client,
        sid,
        {"type": "emit_event", "data": {"type": "alert", "message": "Sensor ghosts"}},
        wait(5),
        {"type": "set_posture", "value": "general_quarters"},
        set_value(45),
        {"type": "adjust_value", "target": "grid", "value": -10},
        {"type": "adjust_value", "target": "grid", "value": 5},
        wait(30),
        {"type": "set_status", "target": "grid", "value": "compromised"},
        {"type": "initiate_hail", "value": True},
        {"type": "play_audio", "target": "/uploads/alarm.mp3"},
        {"type": "stop_audio"},
        log("Impact"),
    )
    pass_time(5)
    await run_due_steps(db)

    [run] = await running(client, sid)
    assert run["steps"] == [
        {"at": 0, "lines": ["Alert: Sensor ghosts"]},
        {
            "at": 5,
            "lines": ["Ship condition: general quarters", "Hull: 45%", "Power Grid: -20%", "Power Grid: +10%"],
        },
        {
            "at": 35,
            "lines": [
                "Power Grid: compromised",
                "Incoming hail: on",
                "Sound: alarm.mp3",
                "Sound: stop",
                "Ship log: Impact",
            ],
        },
    ]
    assert (run["scenario_name"], run["steps_done"], run["error"]) == ("Ambush", 2, None)
    gap = datetime.fromisoformat(run["next_at"]) - datetime.fromisoformat(run["started_at"])
    assert gap == timedelta(seconds=35)


async def test_waits_add_up_and_empty_steps_dont_count(client, db, sid):
    # Given waits at the start, next to each other, and at the end
    resp = await start(client, sid, wait(5), wait(10), log("late"), wait(60))

    # Then there is one step, after 15 seconds
    assert (resp.json()["steps_to_come"], resp.json()["actions_executed"]) == (1, 0)
    [run] = await running(client, sid)
    assert [step["at"] for step in run["steps"]] == [15]
    pass_time(15)
    await run_due_steps(db)
    assert await messages(client, sid) == ["late"]
    assert await running(client, sid) == []


@pytest.mark.parametrize("actions", [[], [wait(5)]], ids=["empty", "only a wait"])
async def test_a_scenario_with_nothing_to_do_ends_at_once(client, sid, actions):
    resp = await start(client, sid, *actions)
    assert resp.json()["steps_to_come"] == 0
    assert await running(client, sid) == []


async def test_a_mistake_in_a_later_step_shows_before_anything_runs(client, sid):
    resp = await start(client, sid, log("one"), wait(5), {"type": "set_value", "target": "gone", "value": 1})

    assert resp.status_code == 422
    assert "System not found: gone" in resp.json()["detail"]
    assert await messages(client, sid) == []
    assert await running(client, sid) == []


@pytest.mark.parametrize("seconds", [0, -5, 3601, 1.5, None])
async def test_waits_are_checked_when_saved(client, sid, seconds):
    resp = await client.post(
        "/api/scenarios", json={"ship_id": sid, "name": "Bad", "actions": [log("one"), wait(seconds)]}
    )
    assert resp.status_code == 422


async def test_a_stored_wait_that_is_wrong_stops_the_scenario_from_starting(client, db, sid):
    scenario = await create_scenario(client, sid, "Old", [log("one"), wait(5), log("two")])
    await db.execute("UPDATE scenarios SET actions = replace(actions, '5', '\"soon\"')")
    await db.commit()

    resp = await client.post(f"/api/scenarios/{scenario['id']}/execute")

    assert resp.status_code == 422
    assert "Invalid wait: soon" in resp.json()["detail"]
    assert await messages(client, sid) == []


async def test_stop_prevents_the_rest_and_keeps_what_ran(client, db, sid):
    await start(client, sid, set_value(50), wait(5), set_value(20))
    [run] = await running(client, sid)

    assert (await stop(client, sid, run["id"])).status_code == 200

    pass_time(60)
    assert await run_due_steps(db) is False
    assert await hull(client) == 50
    assert await running(client, sid) == []
    assert await messages(client, sid, "scenario_stopped") == ["Scenario stopped: Ambush (1 of 2 steps ran)"]
    assert (await stop(client, sid, run["id"])).status_code == 404


async def test_stop_needs_the_right_ship(client, sid):
    await start(client, sid, log("one"), wait(5), log("two"))
    [run] = await running(client, sid)

    assert (await stop(client, "another-ship", run["id"])).status_code == 404
    assert len(await running(client, sid)) == 1


async def test_stop_reaches_a_step_that_waits_for_the_database(concurrent_client):
    # Given a step that is due while someone else is saving
    client = concurrent_client
    sid = (await client.post("/api/ships", json={"name": "S", "seed_type": "blank"})).json()["id"]
    await create_system(client, sid, "hull", "Hull", value=90, status="operational")
    await start(client, sid, set_value(50), wait(5), set_value(20))
    [run] = await running(client, sid)
    pass_time(5)
    async with aiosqlite.connect(database.DB_PATH) as db, aiosqlite.connect(database.DB_PATH) as other:
        await database.configure_connection(db)
        await other.execute("BEGIN IMMEDIATE")
        step = asyncio.create_task(run_due_steps(db))
        await asyncio.sleep(0.1)

        # When the GM stops the scenario before the save ends
        scenario_timeline.stop(run["id"], sid)
        await other.rollback()
        await step

    # Then the step doesn't run
    assert await hull(client) == 50


async def test_one_undo_reverts_every_step(client, db, sid):
    # Given a scenario that ran to the end
    await start(client, sid, set_value(50), log("one"), wait(5), set_value(20), {"type": "set_posture", "value": "red"})
    pass_time(5)
    await run_due_steps(db)
    [record] = await runs(client, sid)
    assert {c["name"] for c in record["changes"]} == {"Hull", "Ship condition"}

    await undo_last(client, sid)

    assert await hull(client) == 90
    assert await rows(db, "SELECT posture FROM posture_state") == [{"posture": "green"}]
    assert await messages(client, sid) == []
    assert await runs(client, sid) == []


async def test_undo_after_a_stop_reverts_the_steps_that_ran(client, sid):
    await start(client, sid, set_value(50), wait(5), set_value(20))
    [run] = await running(client, sid)
    undo = f"/api/scenarios/runs/{run['id']}/undo"

    # While steps are still to come, an undo would be overwritten by the next one
    assert (await client.post(undo)).status_code == 409
    assert await hull(client) == 50

    await stop(client, sid, run["id"])
    assert (await client.post(undo)).status_code == 200
    assert await hull(client) == 90


@pytest.mark.parametrize("first", [0, 1], ids=["latest first", "earliest first"])
@pytest.mark.parametrize("opening", [log("one"), set_value(50)], ids=["writes after", "writes before and after"])
async def test_undoing_overlapping_runs_in_any_order_restores_the_ship(client, db, sid, opening, first):
    # Given a scenario that ran between two steps of another, both changing the hull
    await start(client, sid, opening, wait(5), set_value(20), name="Long")
    await start(client, sid, set_value(30), name="Short")
    pass_time(5)
    await run_due_steps(db)
    stored = await runs(client, sid)
    assert [run["scenario_name"] for run in stored] == ["Long", "Short"]

    for run in (stored[first], stored[1 - first]):
        assert (await client.post(f"/api/scenarios/runs/{run['id']}/undo")).status_code == 200

    assert await hull(client) == 90


@pytest.mark.parametrize("first", [0, 1], ids=["latest first", "earliest first"])
@pytest.mark.parametrize("rest", [[], [wait(5), log("end")]], ids=["short run ended", "short run still going"])
async def test_a_run_that_restores_its_own_change_leaves_nothing_for_others(client, db, sid, rest, first):
    # Given a scenario that started from a value which another one put back itself
    await start(client, sid, set_value(50), log("one"), wait(5), set_value(90), name="Long")
    await start(client, sid, set_value(30), *rest, name="Short")
    for _ in range(2):
        pass_time(5)
        await run_due_steps(db)
    stored = await runs(client, sid)
    assert {run["scenario_name"] for run in stored} == {"Long", "Short"}

    for run in (stored[first], stored[1 - first]):
        assert (await client.post(f"/api/scenarios/runs/{run['id']}/undo")).status_code == 200

    assert await hull(client) == 90


async def test_undo_does_not_bring_back_a_hail_that_ended(client, db, sid):
    # Given a hail that its own scenario ended, so that scenario has nothing to undo
    hail = {"type": "initiate_hail"}
    await start(client, sid, {**hail, "value": True}, wait(5), {**hail, "value": False}, name="Long")
    await start(client, sid, {**hail, "value": False}, log("quiet"), name="Short")
    pass_time(5)
    await run_due_steps(db)
    assert [run["scenario_name"] for run in await runs(client, sid)] == ["Short"]

    await undo_last(client, sid)

    assert await rows(db, "SELECT hail_active FROM posture_state") == [{"hail_active": 0}]


async def test_undo_keeps_an_edit_that_another_run_started_from(client, sid):
    # Given a repair between two scenarios
    await start(client, sid, set_value(50), name="First")
    await client.patch("/api/system-states/hull", json={"value": 70})
    await start(client, sid, set_value(20), name="Second")
    second, first = await runs(client, sid)

    # When the first is undone, then the second
    for run in (first, second):
        await client.post(f"/api/scenarios/runs/{run['id']}/undo")

    # Then the second still goes back to the repaired value: no scenario wrote it
    assert await hull(client) == 70


async def test_undoing_a_repair_leaves_the_earlier_run_alone(client, sid):
    # Given damage, then a scenario that restores the value from before the damage
    await start(client, sid, set_value(20), name="Damage")
    await start(client, sid, set_value(90), name="Repair")

    # When the repair is undone, then the damage
    await undo_last(client, sid)
    assert await hull(client) == 20
    await undo_last(client, sid)

    assert await hull(client) == 90


async def test_no_undo_of_another_run_while_one_runs(client, sid):
    await start(client, sid, set_value(50), name="Old")
    [old] = await runs(client, sid)
    await start(client, sid, set_value(40), wait(5), log("two"), name="New")

    assert (await client.post(f"/api/scenarios/runs/{old['id']}/undo")).status_code == 409
    assert await hull(client) == 40


async def test_no_undo_when_a_scenario_starts_while_it_waits_for_the_database(concurrent_client):
    # Given an undo that waits because someone else is saving
    client = concurrent_client
    sid = (await client.post("/api/ships", json={"name": "S", "seed_type": "blank"})).json()["id"]
    await create_system(client, sid, "hull", "Hull", value=90, status="operational")
    await start(client, sid, set_value(50), name="Old")
    [old] = await runs(client, sid)
    new = await create_scenario(client, sid, "New", [wait(5), set_value(40)])
    async with aiosqlite.connect(database.DB_PATH) as other:
        await other.execute("BEGIN IMMEDIATE")
        undo = asyncio.create_task(client.post(f"/api/scenarios/runs/{old['id']}/undo"))
        await asyncio.sleep(0.1)

        # When a timed scenario starts before the save ends
        assert (await client.post(f"/api/scenarios/{new['id']}/execute")).status_code == 200
        await other.rollback()

    # Then nothing is undone, and it can be later
    assert (await undo).status_code == 409
    assert await hull(client) == 50
    assert [run["id"] for run in await runs(client, sid)] == [old["id"]]


async def test_a_long_run_can_be_undone_after_many_short_ones(client, db, sid):
    await start(client, sid, set_value(50), wait(600), set_value(20), name="Long")
    for _ in range(10):
        await start(client, sid, log("beat"), name="Short")
    pass_time(600)
    await run_due_steps(db)

    assert (await runs(client, sid))[0]["scenario_name"] == "Long"
    await undo_last(client, sid)
    assert await hull(client) == 90


async def test_undo_goes_back_past_an_edit_between_two_steps(client, db, sid):
    await start(client, sid, set_value(50), wait(5), set_value(20))
    await client.patch("/api/system-states/hull", json={"value": 70})
    pass_time(5)
    await run_due_steps(db)
    await undo_last(client, sid)
    assert await hull(client) == 90


async def test_an_edit_between_steps_counts_as_changed_since(client, db, sid):
    # Given a system from the first step that the GM repairs before the second
    await start(client, sid, set_value(50), wait(5), log("two"))
    await client.patch("/api/system-states/hull", json={"value": 70})
    pass_time(5)
    await run_due_steps(db)

    [change] = (await runs(client, sid))[0]["changes"]
    assert (change["set_by_scenario"]["value"], change["now"]["value"], change["changed_since"]) == (50, 70, True)


async def test_steps_that_cancel_out_leave_nothing_to_undo(client, db, sid):
    before = await hull(client)
    hail = [{"type": "initiate_hail", "value": True}, wait(5), {"type": "initiate_hail", "value": False}]
    await start(client, sid, *hail)
    assert len(await runs(client, sid)) == 1
    pass_time(5)
    await run_due_steps(db)
    assert await runs(client, sid) == []
    assert await hull(client) == before


async def test_a_failing_step_ends_the_scenario_and_says_why(client, db, sid):
    # Given a system that is deleted before the step that needs it
    await start(client, sid, log("one"), wait(5), log("two"), set_value(20), wait(5), log("three"))
    await client.delete("/api/system-states/hull")
    pass_time(60)
    await run_due_steps(db)

    # Then nothing of that step or the later one happened, and the GM can read why
    assert await messages(client, sid) == ["one"]
    [run] = await running(client, sid)
    assert (run["steps_done"], run["next_at"], run["error"]) == (1, None, "Action 3: System not found: hull")
    assert await messages(client, sid, "scenario_failed") == [
        "Scenario stopped at step 2 of 3: Ambush. Action 3: System not found: hull"
    ]
    # And its first step can be undone, and the notice dismissed
    await undo_last(client, sid)
    assert await messages(client, sid) == []
    assert (await stop(client, sid, run["id"])).status_code == 200
    assert await running(client, sid) == []
    assert await messages(client, sid, "scenario_stopped") == []


async def test_a_step_that_cant_be_saved_is_not_tried_forever(client, db, sid, monkeypatch):
    await start(client, sid, log("one"), wait(5), log("two"))
    pass_time(5)

    async def locked(*_):
        raise sqlite3.OperationalError("database is locked")

    monkeypatch.setattr(scenario_engine, "load_ship_systems", locked)
    await asyncio.wait_for(run_due_steps(db), 2)

    assert (await running(client, sid))[0]["error"] == "Unexpected error: database is locked"


async def test_a_step_that_fails_while_saving_did_not_happen(client, db, sid, monkeypatch):
    # Given a last step that runs, but whose savepoint (here the whole transaction) can't be saved
    await start(client, sid, set_value(50), wait(5), set_value(20))
    pass_time(5)
    execute = db.execute

    def fail_to_save(sql, *args):
        if sql.startswith("RELEASE"):
            monkeypatch.setattr(db, "execute", execute)
            raise sqlite3.OperationalError("disk I/O error")
        return execute(sql, *args)

    monkeypatch.setattr(db, "execute", fail_to_save)
    await run_due_steps(db)

    # Then its change is gone, and it isn't shown as done
    assert await hull(client) == 50
    [run] = await running(client, sid)
    assert (run["steps_done"], run["error"]) == (1, "disk I/O error")


async def test_scenarios_run_side_by_side(client, db, sid):
    # Given two running scenarios, the second with the earlier step
    await start(client, sid, log("a1"), wait(20), log("a2"), name="A")
    await start(client, sid, log("b1"), wait(5), log("b2"), wait(30), log("b3"), name="B")
    assert [run["scenario_name"] for run in await running(client, sid)] == ["B", "A"]

    pass_time(20)
    await run_due_steps(db)

    assert await messages(client, sid) == ["a1", "b1", "b2", "a2"]
    assert [run["scenario_name"] for run in await running(client, sid)] == ["B"]


async def test_deleting_the_scenario_lets_a_run_finish(client, db, sid):
    scenario = await create_scenario(client, sid, "Ambush", [log("one"), wait(5), log("two")])
    await client.post(f"/api/scenarios/{scenario['id']}/execute")
    await client.delete(f"/api/scenarios/{scenario['id']}")
    pass_time(5)
    await run_due_steps(db)
    assert await messages(client, sid) == ["one", "two"]


async def test_deleting_the_ship_ends_its_runs(client, db, sid):
    await start(client, sid, log("one"), wait(5), log("two"))
    assert (await client.delete(f"/api/ships/{sid}")).status_code == 200
    pass_time(5)
    await run_due_steps(db)
    assert scenario_timeline._runs == {}


async def test_every_step_brings_its_own_sounds(client, db, sid):
    def play(name):
        return {"type": "play_audio", "target": f"/uploads/{name}.mp3"}

    await start(client, sid, play("alarm"), wait(5), play("blast"), log("hit"))
    pass_time(5)
    await run_due_steps(db)

    # GM screens play what each of these entries lists
    events = (await client.get(f"/api/events?ship_id={sid}&types=scenario_executed")).json()
    assert [[c["name"] for c in e["data"]["audio_commands"]] for e in reversed(events)] == [
        ["alarm.mp3"],
        ["blast.mp3"],
    ]
    assert events[0]["message"] == "Scenario executed: Ambush (step 2 of 2)"
    assert (await runs(client, sid))[0]["sounds"] == ["alarm.mp3", "blast.mp3"]


async def test_rehearsal_covers_every_step_and_starts_nothing(client, sid):
    scenario = await create_scenario(client, sid, "Ambush", [set_value(50), wait(5), set_value(20)])
    result = (await client.post(f"/api/scenarios/{scenario['id']}/rehearse")).json()
    assert [(c["before_value"], c["after_value"]) for c in result["system_changes"]] == [(90, 50), (50, 20)]
    assert await running(client, sid) == []
    assert await hull(client) == 90


async def test_the_server_runs_steps_within_a_third_of_a_second(concurrent_client):
    # Given the server's own loop, already asleep when the scenario starts
    client = concurrent_client
    sid = (await client.post("/api/ships", json={"name": "S", "seed_type": "blank"})).json()["id"]
    loop = asyncio.create_task(deadline_loop())
    try:
        await asyncio.sleep(0.3)
        await start(client, sid, log("0"), wait(1), log("1"), wait(1), log("2"))
        [run] = await running(client, sid)
        await asyncio.sleep(2.5)
    finally:
        loop.cancel()
        await asyncio.wait([loop])

    # Then each step lands on its moment
    events = (await client.get(f"/api/events?ship_id={sid}&types=scenario_event")).json()
    began = datetime.fromisoformat(run["started_at"])
    late = {e["message"]: (_utc(e["created_at"]) - began).total_seconds() - int(e["message"]) for e in events}
    assert late.keys() == {"0", "1", "2"}
    assert all(0 <= seconds < 0.3 for seconds in late.values()), late


def _utc(value):
    parsed = datetime.fromisoformat(value)
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)
