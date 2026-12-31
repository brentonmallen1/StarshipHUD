"""Sessions, recaps, and what of them players may read (app/services/game_sessions.py)."""

import asyncio

import pytest

from app.services import events as event_service
from app.services.events import emit_event

PLAYER = {"X-View-As": "player"}


async def start(client, ship, **extra):
    resp = await client.post("/api/game-sessions", json={"ship_id": ship["id"], **extra})
    assert resp.status_code == 200, resp.text
    return resp.json()


async def finished(client, ship, recap="They found the wreck."):
    """A session that ended and has a recap, not shared yet."""
    session = await start(client, ship)
    url = f"/api/game-sessions/{session['id']}"
    await client.post(f"{url}/end")
    await client.patch(url, json={"recap": recap})
    return url


async def test_sessions_are_numbered_and_one_runs_at_a_time(client, ship):
    first = await start(client, ship, title="The wreck")
    assert (first["number"], first["title"], first["ended_at"]) == (1, "The wreck", None)
    refused = await client.post("/api/game-sessions", json={"ship_id": ship["id"]})
    assert refused.status_code == 409
    assert refused.json()["detail"] == "Session 1 is still running. End it first."

    url = f"/api/game-sessions/{first['id']}"
    assert (await client.post(f"{url}/end")).json()["ended_at"]
    assert (await client.post(f"{url}/end")).status_code == 409
    assert (await start(client, ship))["number"] == 2
    listed = (await client.get("/api/game-sessions", params={"ship_id": ship["id"]})).json()
    assert [s["number"] for s in listed] == [2, 1]


async def test_start_clicked_twice_starts_one_session(concurrent_client):
    ship = (await concurrent_client.post("/api/ships", json={"name": "Racer"})).json()
    answers = await asyncio.gather(
        *(concurrent_client.post("/api/game-sessions", json={"ship_id": ship["id"]}) for _ in range(5))
    )
    assert sorted(a.status_code for a in answers) == [200, 409, 409, 409, 409]


async def test_share_needs_an_ended_session_with_a_recap(client, ship):
    session = await start(client, ship)
    url = f"/api/game-sessions/{session['id']}"
    await client.patch(url, json={"recap": "Early draft"})
    assert (await client.post(f"{url}/share")).status_code == 409
    await client.post(f"{url}/end")
    await client.patch(url, json={"recap": "  "})
    assert (await client.post(f"{url}/share")).status_code == 422
    await client.patch(url, json={"recap": "They found the wreck."})
    assert (await client.post(f"{url}/share")).json()["shared_at"]
    assert (await client.post(f"{url}/share")).status_code == 409
    # Players would be left with an empty page
    assert (await client.patch(url, json={"recap": ""})).status_code == 422
    assert (await client.patch(url, json={"title": None})).status_code == 200
    assert (await client.patch(url, json={"recap": None})).status_code == 422


async def test_delete_keeps_the_ship_log(client, ship):
    url = await finished(client, ship)
    assert (await client.delete(url)).json() == {"deleted": True}
    assert (await client.get(url)).status_code == 404
    log = (await client.get("/api/events", params={"ship_id": ship["id"], "type": "game_session"})).json()
    assert {e["message"] for e in log} == {"Session 1 started", "Session 1 ended"}


async def test_session_events_are_those_between_start_and_end(client, ship, db):
    await emit_event(db, ship["id"], "alert", "Before")
    session = await start(client, ship)
    await emit_event(db, ship["id"], "alert", "First")
    await emit_event(db, ship["id"], "log_entry", "Secret", transmitted=False, source="gm")
    url = f"/api/game-sessions/{session['id']}"
    await client.post(f"{url}/end")
    await emit_event(db, ship["id"], "alert", "After")
    messages = [e["message"] for e in (await client.get(f"{url}/events")).json()]
    assert messages == ["Session 1 started", "First", "Secret"]


@pytest.mark.parametrize("ended", [False, True])
async def test_a_session_keeps_its_events_until_its_recap_is_shared(client, ship, db, monkeypatch, ended):
    # Given a log that keeps 5 entries, and a session with more than that
    monkeypatch.setattr(event_service, "SYSTEM_EVENT_CAP", 5)
    await emit_event(db, ship["id"], "alert", "Old")
    session = await start(client, ship)
    url = f"/api/game-sessions/{session['id']}"
    for i in range(10):
        await emit_event(db, ship["id"], "alert", f"#{i}")
    if ended:
        await client.post(f"{url}/end")
        await emit_event(db, ship["id"], "alert", "Next day")

    async def alerts():
        params = {"ship_id": ship["id"], "type": "alert"}
        return [e["message"] for e in (await client.get("/api/events", params=params)).json()]

    # Then only what came before it was dropped
    kept = await alerts()
    assert "Old" not in kept
    assert {f"#{i}" for i in range(10)} <= set(kept)
    # When the recap is shared, the usual limit applies again
    if ended:
        await client.patch(url, json={"recap": "Done"})
        await client.post(f"{url}/share")
        assert len(await alerts()) < 5


async def test_a_session_nobody_ends_does_not_grow_forever(client, ship, db, monkeypatch):
    monkeypatch.setattr(event_service, "SYSTEM_EVENT_CAP", 5)
    monkeypatch.setattr(event_service, "SESSION_EVENT_CAP", 20)
    await start(client, ship)
    for i in range(30):
        await emit_event(db, ship["id"], "alert", f"#{i}")
    log = (await client.get("/api/events", params={"ship_id": ship["id"], "limit": 100})).json()
    assert [e["message"] for e in log] == [f"#{i}" for i in range(29, 9, -1)]


async def test_clearing_the_alert_feed_keeps_the_log_of_the_session(client, ship, db):
    # Given alerts from before and during a session
    await emit_event(db, ship["id"], "alert", "Before")
    session = await start(client, ship)
    url = f"/api/game-sessions/{session['id']}"
    for type, message in (("status_change", "Reactor critical"), ("alert", "Mistake")):
        await emit_event(db, ship["id"], type, message)
    await db.commit()
    feeds = ({"url": "/api/events", "params": {"ship_id": ship["id"]}}, {"url": f"/api/events/feed/{ship['id']}"})
    # When the players clear the feed, after the GM deleted a mistake
    for event in (await client.get(**feeds[0])).json():
        if event["message"] == "Mistake":
            assert (await client.delete(f"/api/events/{event['id']}")).status_code == 200
        elif event["type"] != "game_session":
            assert (await client.post(f"/api/events/{event['id']}/clear", headers=PLAYER)).status_code == 200

    async def stored():
        cursor = await db.execute("SELECT message FROM events WHERE type != 'game_session'")
        return [row["message"] for row in await cursor.fetchall()]

    # Then no feed shows it, but the session still knows the alert
    for feed in feeds:
        assert {e["type"] for e in (await client.get(**feed)).json()} == {"game_session"}
    log = [e["message"] for e in (await client.get(f"{url}/events")).json()]
    assert "Reactor critical" in log and "Mistake" not in log
    assert await stored() == ["Reactor critical"]
    # And it is gone for good once the recap is shared
    await client.post(f"{url}/end")
    await client.patch(url, json={"recap": "Done"})
    await client.post(f"{url}/share")
    assert await stored() == []


async def session_log(client, session):
    """What the session's log holds besides its own start and end: message -> whether players read it."""
    log = (await client.get(f"/api/game-sessions/{session['id']}/events")).json()
    return {e["message"]: e["transmitted"] for e in log if e["type"] not in ("game_session", "scenario_executed")}


@pytest.mark.parametrize("by_scenario", [False, True])
async def test_an_entry_belongs_to_the_session_that_revealed_it(client, ship, db, monkeypatch, by_scenario):
    # Given two messages that the GM wrote before the session, and a limit that drops old entries
    monkeypatch.setattr(event_service, "SYSTEM_EVENT_CAP", 3)
    revealed, kept_back = [
        await emit_event(db, ship["id"], "transmission_received", text, transmitted=False) for text in ("Vex", "Later")
    ]
    await db.commit()
    session = await start(client, ship)
    # When one is revealed
    if by_scenario:
        actions = [{"type": "toggle_transmission", "target": revealed, "value": True}]
        body = {"ship_id": ship["id"], "name": "Reveal", "actions": actions}
        scenario = (await client.post("/api/scenarios", json=body)).json()
        assert (await client.post(f"/api/scenarios/{scenario['id']}/execute")).status_code == 200
    else:
        await client.patch(f"/api/events/{revealed}", json={"transmitted": True})
    # Then it is in the log, in the order that players read it, and stays there beyond the limit
    assert await session_log(client, session) == {"Vex": True}
    for i in range(5):
        await emit_event(db, ship["id"], "note", f"#{i}")
    await db.commit()
    assert list(await session_log(client, session)) == ["Vex", *(f"#{i}" for i in range(5))]
    # Undoing the scenario takes it back, as if nobody had read it
    if by_scenario:
        [run] = (await client.get("/api/scenarios/runs", params={"ship_id": ship["id"]})).json()
        assert (await client.post(f"/api/scenarios/runs/{run['id']}/undo")).status_code == 200
        assert "Vex" not in await session_log(client, session)


async def test_a_message_that_players_cleared_still_counts_as_read(client, ship, db):
    event = await emit_event(db, ship["id"], "transmission_received", "Before")
    session = await start(client, ship)
    await db.commit()
    # Clearing an old message during the session doesn't move it into the session
    await client.post(f"/api/events/{event}/clear", headers=PLAYER)
    assert await session_log(client, session) == {}
    read, taken_back = [await emit_event(db, ship["id"], "transmission_received", t) for t in ("Vex hails", "Oops")]
    await db.commit()
    assert (await client.post(f"/api/events/{read}/clear", headers=PLAYER)).status_code == 200
    await client.patch(f"/api/events/{taken_back}", json={"transmitted": False})
    feed = (await client.get("/api/events", params={"ship_id": ship["id"]}, headers=PLAYER)).json()
    assert feed == []
    assert await session_log(client, session) == {"Vex hails": True, "Oops": False}


async def test_a_message_sent_again_belongs_to_the_session_that_read_it_last(client, ship, db):
    # Given a message that the GM tried out and cleared before the session
    event = await emit_event(db, ship["id"], "transmission_received", "Vex", transmitted=False)
    await db.commit()
    url = f"/api/events/{event}"
    await client.patch(url, json={"transmitted": True})
    await client.post(f"{url}/clear")
    session = await start(client, ship)
    assert await session_log(client, session) == {}
    # When it is transmitted for real, it is in the log, and hiding it twice or clearing it doesn't change that
    await client.patch(url, json={"transmitted": True})
    assert await session_log(client, session) == {"Vex": True}
    await client.post(f"{url}/clear", headers=PLAYER)
    await client.patch(url, json={"transmitted": False})
    assert await session_log(client, session) == {"Vex": True}


async def test_clearing_a_message_that_was_taken_back_does_not_make_it_read(client, ship, db):
    session = await start(client, ship)
    event = await emit_event(db, ship["id"], "transmission_received", "Oops")
    await db.commit()
    await client.patch(f"/api/events/{event}", json={"transmitted": False})
    # A console that hasn't refreshed yet still offers it
    await client.post(f"/api/events/{event}/clear")
    assert await session_log(client, session) == {"Oops": False}


async def test_cleared_alerts_do_not_push_other_entries_out_of_the_log(client, ship, db, monkeypatch):
    monkeypatch.setattr(event_service, "SYSTEM_EVENT_CAP", 5)
    url = await finished(client, ship)
    await db.execute("UPDATE game_sessions SET ended_at = NULL")
    for type in ["log"] * 3 + ["alert"] * 5:
        event_id = await emit_event(db, ship["id"], type, type)
        if type == "alert":
            await event_service.clear(db, event_id)
    await db.commit()
    await client.post(f"{url}/end")
    await client.post(f"{url}/share")
    log = (await client.get("/api/events", params={"ship_id": ship["id"], "type": "log"})).json()
    assert len(log) == 3


async def test_players_learn_of_a_session_only_from_its_shared_recap(client, ship):
    url = await finished(client, ship, "The captain is the traitor.")
    listing = {"params": {"ship_id": ship["id"]}, "headers": PLAYER}

    assert (await client.get("/api/game-sessions", **listing)).json() == []
    assert (await client.get(url, headers=PLAYER)).status_code == 404
    log = await client.get("/api/events", **listing)
    assert "Session" not in log.text

    await client.post(f"{url}/share")
    assert [s["recap"] for s in (await client.get("/api/game-sessions", **listing)).json()] == [
        "The captain is the traitor."
    ]
    assert (await client.get(url, headers=PLAYER)).status_code == 200
    # Its events include the GM's own, so they stay closed
    assert (await client.get(f"{url}/events", headers=PLAYER)).status_code == 403

    # A recap that said too much can be taken back
    assert (await client.delete(f"{url}/share")).json()["shared_at"] is None
    assert (await client.get("/api/game-sessions", **listing)).json() == []


async def test_players_change_nothing(client, ship):
    url = await finished(client, ship)
    await client.post(f"{url}/share")
    for method, path, body in [
        ("POST", "/api/game-sessions", {"ship_id": ship["id"]}),
        ("PATCH", url, {"recap": "We won"}),
        ("POST", f"{url}/end", None),
        ("POST", f"{url}/share", None),
        ("DELETE", f"{url}/share", None),
        ("DELETE", url, None),
    ]:
        assert (await client.request(method, path, json=body, headers=PLAYER)).status_code == 403, (method, path)


async def test_recaps_travel_with_an_exported_ship(client, ship):
    url = await finished(client, ship)
    await client.post(f"{url}/share")
    archive = (await client.get(f"/api/ships/{ship['id']}/export")).content
    resp = await client.post(
        "/api/ships/import", files={"file": ("ship.zip", archive, "application/zip")}, data={"new_name": "Copy"}
    )
    assert resp.status_code == 200, resp.text
    copies = (await client.get("/api/game-sessions", params={"ship_id": resp.json()["ship"]["id"]})).json()
    assert [(s["number"], s["recap"]) for s in copies] == [(1, "They found the wreck.")]
    # The log entries point at the copy, not at the original
    log = (await client.get(f"/api/game-sessions/{copies[0]['id']}/events")).json()
    assert [e["data"]["session_id"] for e in log if e["type"] == "game_session"][:1] == [copies[0]["id"]]


async def test_starting_the_next_session_keeps_the_log_of_one_without_a_shared_recap(client, ship, db, monkeypatch):
    monkeypatch.setattr(event_service, "SYSTEM_EVENT_CAP", 2)
    first = await start(client, ship)
    url = f"/api/game-sessions/{first['id']}"
    for n in range(6):
        await emit_event(db, ship["id"], "alert", f"Alert {n}")
    await db.commit()
    await client.post(f"{url}/end")
    await start(client, ship)
    kept = [e["message"] for e in (await client.get(f"{url}/events")).json()]
    assert [m for m in kept if m.startswith("Alert")] == [f"Alert {n}" for n in range(6)]
