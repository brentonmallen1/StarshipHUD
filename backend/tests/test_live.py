"""
Tests for live update notifications (change broker, middleware, SSE stream).
"""

import asyncio

from app.api import live
from app.services import screens
from app.services.live import ChangeBroker, broker


async def test_broker_wakes_waiters_on_change():
    b = ChangeBroker()
    waiter = asyncio.create_task(b.wait_for_change(b.version, timeout=1))
    await asyncio.sleep(0)
    b.notify()
    assert await waiter is True
    assert b.version == 1


async def test_broker_times_out_without_change():
    b = ChangeBroker()
    assert await b.wait_for_change(b.version, timeout=0.01) is False


async def test_broker_returns_immediately_if_already_changed():
    b = ChangeBroker()
    b.notify()
    assert await b.wait_for_change(0, timeout=0.01) is True


async def test_successful_mutation_notifies(client, ship):
    before = broker.version
    resp = await client.patch(f"/api/ships/{ship['id']}", json={"name": "Renamed"})
    assert resp.status_code == 200
    assert broker.version > before


async def test_reads_and_failed_mutations_do_not_notify(client, ship):
    before = broker.version
    await client.get(f"/api/ships/{ship['id']}")
    resp = await client.patch("/api/ships/does-not-exist", json={"name": "x"})
    assert resp.status_code == 404
    assert broker.version == before


class _FakeRequest:
    def __init__(self, disconnect_after: int):
        self.checks = 0
        self.disconnect_after = disconnect_after

    async def is_disconnected(self) -> bool:
        self.checks += 1
        return self.checks > self.disconnect_after


async def test_stream_emits_change_event(monkeypatch):
    monkeypatch.setattr(live, "COALESCE_SECONDS", 0)
    gen = live.change_events(_FakeRequest(disconnect_after=1))
    assert await gen.__anext__() == "retry: 3000\n\n"
    pending = asyncio.create_task(gen.__anext__())
    await asyncio.sleep(0)
    broker.notify()
    message = await asyncio.wait_for(pending, timeout=1)
    assert message == f"event: change\ndata: {broker.version}\n\n"
    await gen.aclose()


async def test_stream_sends_keepalive(monkeypatch):
    monkeypatch.setattr(live, "KEEPALIVE_SECONDS", 0.01)
    gen = live.change_events(_FakeRequest(disconnect_after=1))
    await gen.__anext__()
    assert await gen.__anext__() == "event: keepalive\ndata: {}\n\n"
    await gen.aclose()


async def _report(client, ship, screen, **body):
    resp = await client.put(f"/api/live/{ship['id']}/screens/{screen}", json=body)
    assert resp.status_code == 200, resp.text


async def _screens(client, ship):
    resp = await client.get(f"/api/live/{ship['id']}/screens")
    assert resp.status_code == 200
    return [(s["name"], s["panel_name"]) for s in resp.json()]


async def test_open_screens_are_listed_with_their_console(client, ship):
    # Given a console, and three screens of which one is on it
    await client.post("/api/panels", json={"ship_id": ship["id"], "name": "Tactical", "slug": "tac", "station_group": "tactical"})
    before = broker.version
    await _report(client, ship, "a", name=" Mara ", panel_slug="tac")
    await _report(client, ship, "b", name="Jonah")
    await _report(client, ship, "c", name="  ", panel_slug="deleted-panel")
    # Then the GM sees them in the order they joined
    assert await _screens(client, ship) == [("Mara", "Tactical"), ("Jonah", None), (None, None)]
    # And a report that repeats every few seconds doesn't make every client refetch
    assert broker.version == before


async def test_a_screen_that_moves_stays_one_screen(client, ship):
    await client.post("/api/panels", json={"ship_id": ship["id"], "name": "Tactical", "slug": "tac", "station_group": "tactical"})
    await _report(client, ship, "a", name="Mara")
    await _report(client, ship, "a", name="Mara", panel_slug="tac")
    assert await _screens(client, ship) == [("Mara", "Tactical")]


async def test_a_silent_screen_is_gone_within_a_minute(client, ship, monkeypatch):
    now = 1000.0
    monkeypatch.setattr(screens.time, "monotonic", lambda: now)
    await _report(client, ship, "closed", name="Mara")
    now += 30
    await _report(client, ship, "open", name="Jonah")
    assert await _screens(client, ship) == [("Mara", None), ("Jonah", None)]
    now += 30
    assert await _screens(client, ship) == [("Jonah", None)]


async def test_screens_belong_to_one_ship(client, ship):
    other = (await client.post("/api/ships", json={"name": "Other", "seed_type": "blank"})).json()
    await _report(client, ship, "a", name="Mara")
    assert await _screens(client, other) == []


async def test_a_name_has_a_limit(client, ship):
    resp = await client.put(f"/api/live/{ship['id']}/screens/a", json={"name": "x" * 41})
    assert resp.status_code == 422
