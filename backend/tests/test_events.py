"""Tests for the Events API."""


async def create_event(client, ship_id, type="alert", severity="info", message="Test event", **kwargs):
    """Helper to create an event."""
    payload = {
        "ship_id": ship_id,
        "type": type,
        "severity": severity,
        "message": message,
    }
    if "data" in kwargs:
        payload["data"] = kwargs["data"]
    if "transmitted" in kwargs:
        payload["transmitted"] = kwargs["transmitted"]
    if "source" in kwargs:
        payload["source"] = kwargs["source"]

    resp = await client.post("/api/events", json=payload)
    assert resp.status_code == 200, resp.text
    return resp.json()


class TestEventCRUD:
    async def test_create_event(self, client, ship):
        event = await create_event(client, ship["id"], type="status_change", severity="warning", message="Hull breach")
        assert event["type"] == "status_change"
        assert event["severity"] == "warning"
        assert event["message"] == "Hull breach"
        assert event["ship_id"] == ship["id"]
        assert event["transmitted"] is True  # default

    async def test_create_event_with_data(self, client, ship):
        event = await create_event(
            client, ship["id"],
            type="alert",
            data={"system_id": "abc", "old_status": "operational"},
        )
        assert event["data"]["system_id"] == "abc"
        assert event["data"]["old_status"] == "operational"

    async def test_create_event_not_transmitted(self, client, ship):
        event = await create_event(client, ship["id"], transmitted=False)
        assert event["transmitted"] is False

    async def test_list_events(self, client, ship):
        await create_event(client, ship["id"], message="Event A")
        await create_event(client, ship["id"], message="Event B")

        resp = await client.get(f"/api/events?ship_id={ship['id']}")
        assert resp.status_code == 200
        assert len(resp.json()) >= 2

    async def test_get_event(self, client, ship):
        event = await create_event(client, ship["id"])
        resp = await client.get(f"/api/events/{event['id']}")
        assert resp.status_code == 200
        assert resp.json()["id"] == event["id"]

    async def test_get_event_not_found(self, client):
        resp = await client.get("/api/events/nonexistent")
        assert resp.status_code == 404

    async def test_delete_event(self, client, ship):
        event = await create_event(client, ship["id"])
        resp = await client.delete(f"/api/events/{event['id']}")
        assert resp.status_code == 200
        assert resp.json()["deleted"] is True

        resp = await client.get(f"/api/events/{event['id']}")
        assert resp.status_code == 404

    async def test_only_alerts_and_transmissions_can_be_cleared(self, client, ship):
        event = await create_event(client, ship["id"], type="log_entry")
        assert (await client.post(f"/api/events/{event['id']}/clear")).status_code == 422
        assert (await client.get(f"/api/events/{event['id']}")).status_code == 200
        assert (await client.post("/api/events/nonexistent/clear")).status_code == 404

    async def test_a_cleared_transmission_can_be_transmitted_again(self, client, ship):
        event = await create_event(client, ship["id"], type="transmission_received")
        url = f"/api/events/{event['id']}"
        assert (await client.post(f"{url}/clear")).status_code == 200
        assert (await client.get(url)).json()["transmitted"] is False
        assert (await client.patch(url, json={"transmitted": True})).json()["transmitted"] is True

    async def test_delete_event_not_found(self, client):
        resp = await client.delete("/api/events/nonexistent")
        assert resp.status_code == 404


class TestEventUpdate:
    async def test_update_event(self, client, ship):
        event = await create_event(client, ship["id"], type="alert", severity="info", message="Original")

        resp = await client.patch(f"/api/events/{event['id']}", json={
            "message": "Updated",
            "severity": "critical",
            "type": "system_failure",
        })
        assert resp.status_code == 200
        updated = resp.json()
        assert updated["message"] == "Updated"
        assert updated["severity"] == "critical"
        assert updated["type"] == "system_failure"

    async def test_update_event_data(self, client, ship):
        event = await create_event(client, ship["id"])
        resp = await client.patch(f"/api/events/{event['id']}", json={
            "data": {"key": "value"},
        })
        assert resp.status_code == 200
        assert resp.json()["data"]["key"] == "value"

    async def test_update_event_transmitted(self, client, ship):
        event = await create_event(client, ship["id"], transmitted=True)
        resp = await client.patch(f"/api/events/{event['id']}", json={"transmitted": False})
        assert resp.status_code == 200
        assert resp.json()["transmitted"] is False

    async def test_update_event_not_found(self, client):
        resp = await client.patch("/api/events/nonexistent", json={"message": "x"})
        assert resp.status_code == 404


class TestEventFiltering:
    async def test_filter_by_type(self, client, ship):
        await create_event(client, ship["id"], type="alert")
        await create_event(client, ship["id"], type="transmission")

        resp = await client.get(f"/api/events?ship_id={ship['id']}&type=alert")
        events = resp.json()
        assert all(e["type"] == "alert" for e in events)

    async def test_filter_by_types_comma_separated(self, client, ship):
        await create_event(client, ship["id"], type="alert")
        await create_event(client, ship["id"], type="transmission")
        await create_event(client, ship["id"], type="status_change")

        resp = await client.get(f"/api/events?ship_id={ship['id']}&types=alert,transmission")
        events = resp.json()
        assert all(e["type"] in ("alert", "transmission") for e in events)
        assert len(events) >= 2

    async def test_filter_by_severity(self, client, ship):
        await create_event(client, ship["id"], severity="info")
        await create_event(client, ship["id"], severity="critical")

        resp = await client.get(f"/api/events?ship_id={ship['id']}&severity=critical")
        events = resp.json()
        assert all(e["severity"] == "critical" for e in events)

    async def test_filter_by_transmitted(self, client, ship):
        await create_event(client, ship["id"], transmitted=True)
        await create_event(client, ship["id"], transmitted=False)

        resp = await client.get(f"/api/events?ship_id={ship['id']}&transmitted=false")
        events = resp.json()
        assert all(e["transmitted"] is False for e in events)

    async def test_sent_entries_are_listed_by_when_they_were_sent(self, client, ship):
        # Given a message prepared before another one was sent
        prepared = await create_event(client, ship["id"], message="Prepared", transmitted=False)
        await create_event(client, ship["id"], message="Routine")
        # When the GM sends the prepared one
        await client.patch(f"/api/events/{prepared['id']}", json={"transmitted": True})
        # Then it is the newest, also when only one is asked for
        sent = (await client.get(f"/api/events?ship_id={ship['id']}&transmitted=true&limit=1")).json()
        assert [e["message"] for e in sent] == ["Prepared"]
        assert sent[0]["transmitted_at"] > sent[0]["created_at"]
        # And the GM's own list keeps the order of writing
        written = (await client.get(f"/api/events?ship_id={ship['id']}")).json()
        assert [e["message"] for e in written] == ["Routine", "Prepared"]

    async def test_filter_by_since(self, client, ship):
        event = await create_event(client, ship["id"])
        # Use a timestamp before the event was created
        resp = await client.get(f"/api/events?ship_id={ship['id']}&since=2020-01-01T00:00:00")
        assert len(resp.json()) >= 1


class TestEventFeed:
    async def test_event_feed(self, client, ship):
        await create_event(client, ship["id"], message="Feed Event 1")
        await create_event(client, ship["id"], message="Feed Event 2")

        resp = await client.get(f"/api/events/feed/{ship['id']}")
        assert resp.status_code == 200
        events = resp.json()
        assert len(events) >= 2

    async def test_event_feed_with_types(self, client, ship):
        await create_event(client, ship["id"], type="alert")
        await create_event(client, ship["id"], type="transmission")

        resp = await client.get(f"/api/events/feed/{ship['id']}?types=alert")
        events = resp.json()
        assert all(e["type"] == "alert" for e in events)

    async def test_event_feed_with_transmitted(self, client, ship):
        await create_event(client, ship["id"], transmitted=False)
        await create_event(client, ship["id"], transmitted=True)

        resp = await client.get(f"/api/events/feed/{ship['id']}?transmitted=true")
        events = resp.json()
        assert all(e["transmitted"] is True for e in events)


class TestEventSource:
    async def test_create_event_default_source(self, client, ship):
        event = await create_event(client, ship["id"])
        assert event["source"] == "system"

    async def test_create_event_gm_source(self, client, ship):
        event = await create_event(client, ship["id"], type="log_entry", source="gm")
        assert event["source"] == "gm"
        assert event["type"] == "log_entry"

    async def test_filter_by_source(self, client, ship):
        await create_event(client, ship["id"], message="System event", source="system")
        await create_event(client, ship["id"], type="log_entry", message="GM log", source="gm")

        resp = await client.get(f"/api/events?ship_id={ship['id']}&source=gm")
        events = resp.json()
        assert all(e["source"] == "gm" for e in events)
        assert len(events) >= 1

    async def test_update_source(self, client, ship):
        event = await create_event(client, ship["id"])
        resp = await client.patch(f"/api/events/{event['id']}", json={"source": "gm"})
        assert resp.status_code == 200
        assert resp.json()["source"] == "gm"


class TestEventPruning:
    async def test_system_events_pruned_beyond_cap(self, client, ship):
        """System events beyond 250 should be pruned."""
        # Create 260 system events
        for i in range(260):
            await create_event(client, ship["id"], message=f"Event {i}", source="system")

        resp = await client.get(f"/api/events?ship_id={ship['id']}&source=system&limit=500")
        events = resp.json()
        assert len(events) <= 250

    async def test_what_the_gm_prepared_is_not_pruned(self, client, ship):
        # Given an alert and two transmissions that the GM wrote, one of them already sent
        prepared = await create_event(client, ship["id"], message="Prepared", transmitted=False)
        kept = [
            prepared,
            await create_event(client, ship["id"], type="transmission_received", transmitted=False),
            await create_event(client, ship["id"], type="transmission_received"),
        ]
        routine = await create_event(client, ship["id"], type="status_change")

        async def status_of(event):
            return (await client.get(f"/api/events/{event['id']}")).status_code

        # When more system events follow than the ship keeps
        for i in range(255):
            await create_event(client, ship["id"], type="status_change", message=f"System {i}")
        # Then only the routine one is gone
        assert await status_of(routine) == 404
        assert [await status_of(e) for e in kept] == [200, 200, 200]

        # And the alert counts as new when players get it, not as the oldest event
        await client.patch(f"/api/events/{prepared['id']}", json={"transmitted": True})
        await create_event(client, ship["id"], type="status_change")
        assert await status_of(prepared) == 200
        # Until it is as old as any other event that goes
        for i in range(255):
            await create_event(client, ship["id"], type="status_change", message=f"Later {i}")
        assert await status_of(prepared) == 404

    async def test_gm_events_not_pruned(self, client, ship):
        """GM events should never be pruned regardless of count."""
        # Create some GM events
        for i in range(5):
            await create_event(client, ship["id"], type="log_entry", message=f"GM Log {i}", source="gm")

        # Create enough system events to trigger pruning
        for i in range(255):
            await create_event(client, ship["id"], message=f"System {i}", source="system")

        # All GM events should still exist
        resp = await client.get(f"/api/events?ship_id={ship['id']}&source=gm&limit=500")
        gm_events = resp.json()
        assert len(gm_events) == 5
