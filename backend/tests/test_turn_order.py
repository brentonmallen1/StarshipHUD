"""Tests for the turn order API."""

import asyncio

import pytest


async def add(client, ship_id, *names, **fields):
    resp = await client.post(
        f"/api/turn-order/{ship_id}/entries", json={"entries": [{"name": name, **fields} for name in names]}
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


async def act(client, ship_id, action, order):
    """Press Next or Previous on a screen that shows `order`."""
    resp = await client.post(
        f"/api/turn-order/{ship_id}/{action}", json={"current_id": order["current_id"], "round": order["round"]}
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


async def set_mode(client, ship_id, active):
    resp = await client.patch(f"/api/turn-order/{ship_id}", json={"active": active})
    assert resp.status_code == 200, resp.text
    return resp.json()


async def seen_by_players(client, ship_id):
    return (await client.get(f"/api/turn-order/{ship_id}", headers={"X-View-As": "player"})).json()


def names(order):
    return [entry["name"] for entry in order["entries"]]


def now(order):
    return next((entry["name"] for entry in order["entries"] if entry["id"] == order["current_id"]), None)


def entry_id(order, name):
    return next(entry["id"] for entry in order["entries"] if entry["name"] == name)


@pytest.fixture
def sid(ship):
    return ship["id"]


@pytest.fixture
async def order(client, sid):
    """Pilot, Raider and Gunner with turn mode on."""
    await add(client, sid, "Pilot", "Raider", "Gunner")
    return await set_mode(client, sid, True)


class TestNames:
    async def test_a_name_is_trimmed_and_may_be_as_long_as_a_crew_name(self, client, sid):
        assert names(await add(client, sid, f"  {'x' * 200} ")) == ["x" * 200]

    @pytest.mark.parametrize("name", ["", "   ", "x" * 201])
    async def test_a_blank_or_endless_name_is_refused(self, client, sid, name):
        resp = await client.post(f"/api/turn-order/{sid}/entries", json={"entries": [{"name": name}]})
        assert resp.status_code == 422


class TestTurns:
    async def test_a_ship_starts_without_an_order(self, client, sid):
        resp = await client.get(f"/api/turn-order/{sid}")
        assert resp.json() == {"active": False, "round": 1, "current_id": None, "entries": []}

    async def test_the_first_one_added_acts_first(self, order):
        assert names(order) == ["Pilot", "Raider", "Gunner"]
        assert (now(order), order["round"], order["active"]) == ("Pilot", 1, True)

    async def test_turns_go_around_and_start_a_new_round(self, client, sid, order):
        seen = []
        for _ in range(3):
            order = await act(client, sid, "next", order)
            seen.append((now(order), order["round"], [e["acted"] for e in order["entries"]]))
        assert seen == [
            ("Raider", 1, [True, False, False]),
            ("Gunner", 1, [True, True, False]),
            ("Pilot", 2, [False, False, False]),
        ]

    async def test_back_crosses_rounds_and_stops_at_the_start(self, client, sid, order):
        same = await act(client, sid, "previous", order)
        assert (now(same), same["round"]) == ("Pilot", 1)
        for _ in range(3):
            order = await act(client, sid, "next", order)
        order = await act(client, sid, "previous", order)
        assert (now(order), order["round"]) == ("Gunner", 1)

    async def test_start_over(self, client, sid, order):
        for _ in range(4):
            order = await act(client, sid, "next", order)
        order = (await client.post(f"/api/turn-order/{sid}/restart")).json()
        assert (now(order), order["round"], order["active"]) == ("Pilot", 1, True)

    async def test_a_press_on_an_outdated_screen_changes_nothing(self, client, sid, order):
        await act(client, sid, "next", order)
        again = await act(client, sid, "next", order)
        assert (now(again), again["round"]) == ("Raider", 1)
        back = await act(client, sid, "previous", order)
        assert (now(back), back["round"]) == ("Raider", 1)

    async def test_a_double_click_moves_one_turn(self, concurrent_client):
        client = concurrent_client
        sid = (await client.post("/api/ships", json={"name": "Race"})).json()["id"]
        order = await add(client, sid, "Pilot", "Raider", "Gunner")
        await asyncio.gather(*(act(client, sid, "next", order) for _ in range(2)))
        assert now((await client.get(f"/api/turn-order/{sid}")).json()) == "Raider"

    async def test_turn_mode_keeps_the_place_and_logs_once(self, client, sid, order):
        await act(client, sid, "next", order)
        for active in (False, False, True):
            order = await set_mode(client, sid, active)
        assert now(order) == "Raider"
        events = (await client.get(f"/api/events?ship_id={sid}")).json()
        logged = [e["message"] for e in events if e["type"] == "turn_mode"]
        assert sorted(logged) == ["Turn order ended", "Turn order started", "Turn order started"]


class TestEntries:
    async def test_removing_who_acts_gives_the_turn_to_the_next(self, client, sid, order):
        order = (await client.delete(f"/api/turn-order/{sid}/entries/{entry_id(order, 'Pilot')}")).json()
        assert (now(order), order["round"]) == ("Raider", 1)

    async def test_removing_the_last_in_line_while_acting_starts_a_round(self, client, sid, order):
        for _ in range(2):
            order = await act(client, sid, "next", order)
        order = (await client.delete(f"/api/turn-order/{sid}/entries/{entry_id(order, 'Gunner')}")).json()
        assert (now(order), order["round"]) == ("Pilot", 2)

    async def test_removing_someone_else_keeps_the_turn(self, client, sid, order):
        order = await act(client, sid, "next", order)
        order = (await client.delete(f"/api/turn-order/{sid}/entries/{entry_id(order, 'Pilot')}")).json()
        assert (names(order), now(order)) == (["Raider", "Gunner"], "Raider")

    async def test_removing_everyone_ends_turn_mode(self, client, sid, order):
        assert (await client.delete(f"/api/turn-order/{sid}/entries")).json() == {
            "active": False, "round": 1, "current_id": None, "entries": [],
        }

    async def test_removing_the_only_one_ends_turn_mode(self, client, sid):
        order = await add(client, sid, "Pilot")
        await set_mode(client, sid, True)
        order = (await client.delete(f"/api/turn-order/{sid}/entries/{order['current_id']}")).json()
        assert (order["active"], order["entries"]) == (False, [])

    async def test_reorder_keeps_whose_turn_it_is(self, client, sid, order):
        order = await act(client, sid, "next", order)
        ids = [entry_id(order, name) for name in ("Gunner", "Raider", "Pilot")]
        order = (await client.post(f"/api/turn-order/{sid}/reorder", json={"entry_ids": ids})).json()
        assert (names(order), now(order)) == (["Gunner", "Raider", "Pilot"], "Raider")

    async def test_reorder_refuses_an_outdated_list(self, client, sid, order):
        ids = [entry["id"] for entry in order["entries"]][:2]
        resp = await client.post(f"/api/turn-order/{sid}/reorder", json={"entry_ids": ids})
        assert resp.status_code == 409

    async def test_entries_of_another_ship_are_not_found(self, client, sid, order):
        other = (await client.post("/api/ships", json={"name": "Other"})).json()["id"]
        url = f"/api/turn-order/{other}/entries/{order['current_id']}"
        assert (await client.patch(url, json={"hidden": True})).status_code == 404
        assert (await client.delete(url)).status_code == 404
        assert names((await client.get(f"/api/turn-order/{sid}")).json()) == ["Pilot", "Raider", "Gunner"]


class TestPlayers:
    async def test_players_see_nothing_while_turn_mode_is_off(self, client, sid):
        await add(client, sid, "Pilot", "Raider")
        assert (await seen_by_players(client, sid))["entries"] == []

    async def test_players_never_get_a_hidden_entry(self, client, sid, order):
        url = f"/api/turn-order/{sid}/entries/{entry_id(order, 'Raider')}"
        order = (await client.patch(url, json={"hidden": True})).json()
        assert names(order) == ["Pilot", "Raider", "Gunner"]
        await act(client, sid, "next", order)
        seen = await seen_by_players(client, sid)
        assert (names(seen), seen["current_id"]) == (["Pilot", "Gunner"], None)
        assert [entry["acted"] for entry in seen["entries"]] == [True, False]

    async def test_a_gm_can_ask_for_what_players_see(self, client, sid, order):
        await add(client, sid, "Boarder", hidden=True)
        seen = (await client.get(f"/api/turn-order/{sid}?visible_only=true")).json()
        assert names(seen) == ["Pilot", "Raider", "Gunner"]

    async def test_players_cannot_change_it(self, client, sid, order):
        place = {"current_id": order["current_id"], "round": 1}
        entry = f"/api/turn-order/{sid}/entries/{order['current_id']}"
        for method, url, body in [
            ("PATCH", f"/api/turn-order/{sid}", {"active": False}),
            ("POST", f"/api/turn-order/{sid}/next", place),
            ("POST", f"/api/turn-order/{sid}/previous", place),
            ("POST", f"/api/turn-order/{sid}/restart", None),
            ("POST", f"/api/turn-order/{sid}/reorder", {"entry_ids": []}),
            ("POST", f"/api/turn-order/{sid}/entries", {"entries": [{"name": "Me"}]}),
            ("PATCH", entry, {"hidden": True}),
            ("DELETE", entry, None),
            ("DELETE", f"/api/turn-order/{sid}/entries", None),
        ]:
            resp = await client.request(method, url, json=body, headers={"X-View-As": "player"})
            assert resp.status_code == 403, (method, url)


async def test_a_copy_of_the_ship_keeps_the_order(client, sid, order):
    await act(client, sid, "next", order)
    archive = (await client.get(f"/api/ships/{sid}/export")).content
    resp = await client.post(
        "/api/ships/import", files={"file": ("ship.zip", archive, "application/zip")}, data={"new_name": "Copy"}
    )
    assert resp.status_code == 200, resp.text
    copy = (await client.get(f"/api/turn-order/{resp.json()['ship']['id']}")).json()
    assert (names(copy), now(copy), copy["active"]) == (["Pilot", "Raider", "Gunner"], "Raider", True)
