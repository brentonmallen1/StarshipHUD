"""Tests for undoing scenario runs."""

import asyncio

import pytest

from tests.test_scenarios import create_scenario, create_system


async def run(client, ship_id, *actions, name="Ambush"):
    scenario = await create_scenario(client, ship_id, name, list(actions))
    resp = await client.post(f"/api/scenarios/{scenario['id']}/execute")
    assert resp.status_code == 200, resp.text


async def runs(client, ship_id):
    resp = await client.get(f"/api/scenarios/runs?ship_id={ship_id}")
    assert resp.status_code == 200, resp.text
    return resp.json()


async def undo_last(client, ship_id):
    run_id = (await runs(client, ship_id))[0]["id"]
    resp = await client.post(f"/api/scenarios/runs/{run_id}/undo")
    assert resp.status_code == 200, resp.text


async def rows(db, sql, *params):
    return [dict(r) for r in await (await db.execute(sql, params)).fetchall()]


@pytest.fixture
async def targets(client, db, ship):
    """One record for every kind of scenario target."""
    sid = ship["id"]
    await create_system(client, sid, "hull", "Hull", value=90, status="operational")
    await create_system(client, sid, "turret", "Turret", depends_on=["hull"])
    for sql in (
        "INSERT INTO events (id, ship_id, type, message, transmitted, source) VALUES ('msg', ?, 'transmission_received', 'Hello', 0, 'gm')",  # noqa: E501
        "INSERT INTO sensor_contacts (id, ship_id, label, visible) VALUES ('raider', ?, 'Raider', 0)",
        "INSERT INTO holomap_layers (id, ship_id, name, image_url) VALUES ('deck', ?, 'Deck', 'placeholder')",
    ):
        await db.execute(sql, (sid,))
    await db.execute(
        "INSERT INTO holomap_markers (id, layer_id, type, x, y, label, visible) VALUES ('fire', 'deck', 'fire', 0, 0, 'Fire', 0)"  # noqa: E501
    )
    await db.commit()
    return sid


SYSTEM = "SELECT status, value FROM system_states WHERE id = 'hull'"
CONDITION = "SELECT posture, roe, posture_set_at, posture_set_by, hail_active FROM posture_state"


@pytest.mark.parametrize(
    ("action", "changed"),
    [
        ({"type": "set_status", "target": "hull", "value": "critical"}, SYSTEM),
        ({"type": "set_value", "target": "hull", "value": 20}, SYSTEM),
        ({"type": "adjust_value", "target": "hull", "value": -50}, SYSTEM),
        ({"type": "set_posture", "value": "red"}, CONDITION),
        ({"type": "initiate_hail", "value": True}, CONDITION),
        ({"type": "toggle_transmission", "target": "msg"}, "SELECT transmitted FROM events WHERE id = 'msg'"),
        ({"type": "toggle_holomap_marker", "target": "fire"}, "SELECT visible FROM holomap_markers"),
        ({"type": "toggle_sensor_contact", "target": "raider"}, "SELECT visible FROM sensor_contacts"),
        ({"type": "emit_event", "data": {"message": "Boom"}}, "SELECT id FROM events WHERE transmitted = 1"),
    ],
    ids=lambda p: p["type"] if isinstance(p, dict) else "",
)
async def test_undo_restores_what_each_action_changed(client, db, targets, action, changed):
    # Given a ship before the scenario
    before = await rows(db, changed)
    log = "SELECT id FROM events WHERE transmitted = 1 ORDER BY id"
    log_before = await rows(db, log)

    # When the scenario runs and is undone
    await run(client, targets, action)
    assert await rows(db, changed) != before
    await undo_last(client, targets)

    # Then the ship and the players' log are as they were, and the GM's log keeps a record
    assert await rows(db, changed) == before
    assert await rows(db, log) == log_before
    private = await rows(db, "SELECT type FROM events WHERE type LIKE 'scenario_%' AND transmitted = 0")
    assert sorted(r["type"] for r in private) == ["scenario_executed", "scenario_undone"]
    assert await runs(client, targets) == []


async def test_several_changes_to_one_system_go_back_to_the_first_value(client, db, targets):
    await run(
        client,
        targets,
        {"type": "set_value", "target": "hull", "value": 50},
        {"type": "adjust_value", "target": "hull", "value": -30},
    )

    [listed] = await runs(client, targets)
    assert [(c["now"]["value"], c["after_undo"]["value"]) for c in listed["changes"]] == [(20, 90)]
    await undo_last(client, targets)
    assert await rows(db, SYSTEM) == [{"status": "operational", "value": 90}]


async def test_other_changes_made_since_survive(client, db, targets):
    """Given an unrelated edit after the run, when the run is undone, then the edit stays."""
    await run(client, targets, {"type": "set_value", "target": "hull", "value": 20})
    await client.patch("/api/system-states/turret", json={"value": 70})

    assert (await runs(client, targets))[0]["changes"][0]["changed_since"] is False
    await undo_last(client, targets)

    assert await rows(db, "SELECT value FROM system_states WHERE id = 'turret'") == [{"value": 70}]


async def test_list_says_when_a_value_changed_since(client, db, targets):
    await run(client, targets, {"type": "set_value", "target": "hull", "value": 50}, name="Breach")
    await client.patch("/api/system-states/hull", json={"value": 58})

    [listed] = await runs(client, targets)
    assert listed["scenario_name"] == "Breach"
    [change] = listed["changes"]
    assert change["changed_since"] is True
    assert change["max_value"] == 100
    assert (change["now"]["value"], change["set_by_scenario"]["value"], change["after_undo"]["value"]) == (58, 50, 90)

    await undo_last(client, targets)
    assert await rows(db, SYSTEM) == [{"status": "operational", "value": 90}]


async def test_undoing_an_older_run_warns_about_the_newer_one(client, db, targets):
    """Given two runs set the condition, undoing the first goes back to before both and says so."""
    await run(client, targets, {"type": "set_posture", "value": "yellow"})
    await run(client, targets, {"type": "set_posture", "value": "red"})

    newer, older = await runs(client, targets)
    assert [r["changes"][0]["changed_since"] for r in (newer, older)] == [False, True]
    assert (await client.post(f"/api/scenarios/runs/{older['id']}/undo")).status_code == 200
    assert await rows(db, "SELECT posture FROM posture_state") == [{"posture": "green"}]


async def test_a_status_set_apart_from_its_value_comes_back(client, db, targets):
    """Given a system shut down at 90%, the undo does not work out a status from the value."""
    await db.execute("UPDATE system_states SET status = 'offline' WHERE id = 'hull'")
    await db.commit()
    await run(client, targets, {"type": "set_value", "target": "hull", "value": 20})

    await undo_last(client, targets)

    assert await rows(db, SYSTEM) == [{"status": "offline", "value": 90}]


async def test_a_deleted_target_is_skipped(client, db, targets):
    """Given one of two targets was deleted since, the undo still restores the other."""
    await run(
        client,
        targets,
        {"type": "set_value", "target": "turret", "value": 10},
        {"type": "set_value", "target": "hull", "value": 20},
    )
    await client.delete("/api/system-states/turret")

    changes = {c["name"]: c for c in (await runs(client, targets))[0]["changes"]}
    assert changes["Turret"]["now"] is None
    await undo_last(client, targets)
    assert await rows(db, SYSTEM) == [{"status": "operational", "value": 90}]


async def test_undo_respects_a_lower_maximum(client, db, targets):
    await run(client, targets, {"type": "set_value", "target": "hull", "value": 20})
    await client.patch("/api/system-states/hull", json={"max_value": 60})

    await undo_last(client, targets)

    assert await rows(db, SYSTEM) == [{"status": "optimal", "value": 60}]


async def test_only_the_last_ten_runs_are_kept(client, targets):
    for number in range(12):
        await run(client, targets, {"type": "emit_event", "data": {"message": "Hit"}}, name=f"Hit {number}")

    names = [r["scenario_name"] for r in await runs(client, targets)]
    assert names == [f"Hit {number}" for number in range(11, 1, -1)]


async def test_sounds_are_listed_and_a_sound_alone_is_not_a_run(client, targets):
    sound = {"type": "play_audio", "target": "/uploads/audio/siren.mp3"}
    await run(client, targets, sound)
    assert await runs(client, targets) == []

    await run(client, targets, sound, {"type": "set_posture", "value": "red"})
    assert (await runs(client, targets))[0]["sounds"] == ["siren.mp3"]


async def test_rehearsal_and_failed_runs_leave_nothing_to_undo(client, db, targets):
    actions = [{"type": "set_posture", "value": "red"}, {"type": "set_value", "target": "gone", "value": 1}]
    scenario = await create_scenario(client, targets, "Broken", actions)

    assert (await client.post(f"/api/scenarios/{scenario['id']}/rehearse")).status_code == 200
    assert (await client.post(f"/api/scenarios/{scenario['id']}/execute")).status_code == 422

    assert await rows(db, "SELECT id FROM scenario_runs") == []


async def test_a_double_click_undoes_once(concurrent_client):
    """Given two undo requests at the same moment, exactly one is applied."""
    client = concurrent_client
    ship = (await client.post("/api/ships", json={"name": "Racer", "seed_type": "blank"})).json()
    await run(client, ship["id"], {"type": "set_posture", "value": "red"})
    url = f"/api/scenarios/runs/{(await runs(client, ship['id']))[0]['id']}/undo"

    codes = [r.status_code for r in await asyncio.gather(client.post(url), client.post(url))]

    assert sorted(codes) == [200, 404]
    undone = await client.get(f"/api/events?ship_id={ship['id']}&types=scenario_undone")
    assert len(undone.json()) == 1


async def test_setting_the_same_condition_gives_the_old_rules_of_engagement_back(client, db, targets):
    """Given a red ship with its own rules, a run that sets red again changes only the rules, and they come back."""
    await db.execute("UPDATE posture_state SET posture = 'red', roe = ?", ('{"weapons_safeties": "on"}',))
    await db.commit()
    before = await rows(db, CONDITION)
    await run(client, targets, {"type": "set_posture", "value": "red"})
    assert await rows(db, CONDITION) != before

    # Red to red is nothing to show, unless the undo would now change the condition
    assert (await runs(client, targets))[0]["changes"] == []
    await client.patch(f"/api/ships/{targets}/posture?posture=yellow")
    [change] = (await runs(client, targets))[0]["changes"]
    assert (change["now"]["posture"], change["after_undo"]["posture"]) == ("yellow", "red")

    await undo_last(client, targets)
    assert await rows(db, CONDITION) == before
