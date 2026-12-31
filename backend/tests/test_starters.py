"""Tests for creating a ship from a starter."""

import json
import re
from datetime import UTC, datetime, timedelta

import pytest

from app.config import settings
from app.models.ship import Starter
from app.services.starters import STARTERS_DIR

LAPTOP_ROWS = 21  # more would shrink a console on a 1366x768 laptop
VIEW_AS_PLAYER = {"X-View-As": "player"}


@pytest.fixture(params=list(Starter))
def starter(request) -> Starter:
    return request.param


async def create(client, starter, name="Test Pilot", **fields) -> dict:
    resp = await client.post("/api/ships", json={"name": name, "starter": starter, **fields})
    assert resp.status_code == 200, resp.text
    return resp.json()


async def get(client, path, **kwargs):
    resp = await client.get(path, **kwargs)
    assert resp.status_code == 200, resp.text
    return resp.json()


async def test_ship_gets_the_starters_content(client, starter):
    # Given what the GM was shown
    [shown] = [s for s in await get(client, "/api/ships/starters") if s["id"] == starter]
    # When they create it under another name
    ship = await create(client, starter)
    # Then the ship has that name, and the rest as shown
    assert ship["name"] == "Test Pilot"
    assert [ship[k] for k in ("ship_class", "registry", "description")] == [
        shown[k] for k in ("ship_class", "registry", "description")
    ]
    panels = await get(client, f"/api/panels?ship_id={ship['id']}", headers=VIEW_AS_PLAYER)
    assert sorted(p["name"] for p in panels) == sorted(shown["consoles"]) != []
    layers = await get(client, f"/api/holomap/layers?ship_id={ship['id']}")
    assert [layer["name"] for layer in layers if not layer["visible"]] == shown["hidden_decks"]
    assert len([layer for layer in layers if layer["visible"]]) == len(shown["decks"]) > 0


async def test_every_deck_plan_is_a_file_of_the_ship(client, starter, uploads_dir):
    ship = await create(client, starter)
    layers = await get(client, f"/api/holomap/layers?ship_id={ship['id']}")
    assert layers
    for layer in layers:
        assert (uploads_dir / layer["image_url"].removeprefix("/uploads/")).read_text().startswith("<svg")


async def test_filled_in_fields_replace_the_starters(client):
    ship = await create(client, "freighter", ship_class="Tug", registry=None, theme_preset="holo")
    assert (ship["ship_class"], ship["registry"], ship["theme_preset"]) == ("Tug", None, "holo")
    assert ship["description"] and ship["attributes"]["crew_count"] == 5


async def test_blank_ship_keeps_its_theme(client):
    resp = await client.post("/api/ships", json={"name": "Bare", "theme_preset": "amber"})
    ship = resp.json()
    assert ship["theme_preset"] == "amber"
    assert (await get(client, f"/api/ships/{ship['id']}/posture"))["posture"] == "green"
    assert await get(client, f"/api/panels?ship_id={ship['id']}") == []


async def test_a_name_in_use_is_refused(client, ship):
    resp = await client.post("/api/ships", json={"name": ship["name"], "starter": "corvette"})
    assert resp.status_code == 409
    assert ship["name"] in resp.json()["detail"]
    assert len(await get(client, "/api/ships")) == 1


async def test_unknown_starter_is_refused(client):
    resp = await client.post("/api/ships", json={"name": "X", "starter": "../secrets"})
    assert resp.status_code == 422


async def test_every_scenario_passes_a_rehearsal(client, starter):
    ship = await create(client, starter)
    scenarios = await get(client, f"/api/scenarios?ship_id={ship['id']}")
    assert scenarios
    for scenario in scenarios:
        result = (await client.post(f"/api/scenarios/{scenario['id']}/rehearse")).json()
        assert result["can_execute"] is True, scenario["name"]
        assert not result["errors"], scenario["name"]


async def test_nothing_is_older_than_the_ship(client, db, starter):
    before = datetime.now(UTC)
    ship = await create(client, starter)
    cursor = await db.execute("SELECT created_at FROM events WHERE ship_id = ?", (ship["id"],))
    times = [datetime.fromisoformat(row["created_at"]) for row in await cursor.fetchall()]
    assert times
    # The export was made a few minutes after its first log entry
    assert min(times) > before - timedelta(hours=1)
    assert max(times) <= datetime.now(UTC)
    for timer in await get(client, f"/api/timers?ship_id={ship['id']}"):
        assert timer["paused_at"], "a timer must wait for the GM"


async def test_a_player_never_receives_a_hidden_deck(client):
    # Given a freighter whose hidden compartments nobody has found
    ship = await create(client, "freighter")
    layers = await get(client, f"/api/holomap/layers?ship_id={ship['id']}")
    [hidden] = [layer for layer in layers if not layer["visible"]]
    # Then a player gets it in no list and by no ID
    seen = await get(client, f"/api/holomap/layers?ship_id={ship['id']}", headers=VIEW_AS_PLAYER)
    assert len(seen) == len(layers) - 1
    assert hidden["id"] not in json.dumps(seen)
    path = f"/api/holomap/layers/{hidden['id']}"
    assert (await client.get(path, headers=VIEW_AS_PLAYER)).status_code == 404
    # And the log doesn't tell them what the GM does there
    markers = "/api/holomap/layers/{}/markers"
    for layer in (hidden, seen[0]):
        marker = {"type": "hazard", "x": 0.5, "y": 0.5, "label": f"Mark on {layer['name']}"}
        created = (await client.post(markers.format(layer["id"]), json=marker)).json()
        await client.delete(f"/api/holomap/markers/{created['id']}")
    log = json.dumps(await get(client, f"/api/events?ship_id={ship['id']}", headers=VIEW_AS_PLAYER))
    assert seen[0]["name"] in log
    assert hidden["name"] not in log
    # When the GM shows the layer, the player gets it
    await client.patch(path, json={"visible": True})
    assert (await get(client, path, headers=VIEW_AS_PLAYER))["markers"]


async def test_a_player_cannot_see_the_choice(client):
    assert (await client.get("/api/ships/starters", headers=VIEW_AS_PLAYER)).status_code == 403


def test_consoles_fit_a_laptop_and_texts_leave_out_the_ships_name(starter):
    """The GM can choose another name, so only the ship's own row may hold it."""
    data = json.loads((STARTERS_DIR / starter / "ship.json").read_text())
    name = data["ships"][0]["name"]
    players = {p["id"] for p in data["panels"] if "player" in p["role_visibility"]}
    bottoms = [w["y"] + w["height"] for w in data["widget_instances"] if w["panel_id"] in players]
    assert bottoms and max(bottoms) <= LAPTOP_ROWS
    rest = json.dumps({table: rows for table, rows in data.items() if table != "ships"})
    assert not re.search(rf"\b{re.escape(name.removeprefix('ISV '))}\b", rest)


def test_tests_leave_the_real_uploads_alone(uploads_dir):
    assert settings.uploads_dir == str(uploads_dir)
