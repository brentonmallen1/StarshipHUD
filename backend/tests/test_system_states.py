"""Tests for the System States API."""

import pytest

from app.models.system_state import validate_thresholds


async def create_system(client, ship_id, system_id, name, **kwargs):
    """Helper to create a system state."""
    payload = {
        "id": system_id,
        "ship_id": ship_id,
        "name": name,
        "status": kwargs.get("status", "optimal"),
        "value": kwargs.get("value", 100),
        "max_value": kwargs.get("max_value", 100),
        "unit": kwargs.get("unit", "%"),
        "category": kwargs.get("category"),
        "depends_on": kwargs.get("depends_on", []),
    }
    resp = await client.post("/api/system-states", json=payload)
    assert resp.status_code == 200, resp.text
    return resp.json()


class TestSystemStateCRUD:
    async def test_create_system_state(self, client, ship):
        data = await create_system(client, ship["id"], "reactor", "Main Reactor")
        assert data["id"] == "reactor"
        assert data["name"] == "Main Reactor"
        assert data["status"] == "optimal"
        assert data["value"] == 100
        assert data["effective_status"] == "optimal"

    async def test_list_system_states(self, client, ship):
        await create_system(client, ship["id"], "hull", "Hull")
        await create_system(client, ship["id"], "shields", "Shields")

        resp = await client.get(f"/api/system-states?ship_id={ship['id']}")
        assert resp.status_code == 200
        systems = resp.json()
        assert len(systems) == 2

    async def test_list_by_category(self, client, ship):
        await create_system(client, ship["id"], "reactor", "Reactor", category="power")
        await create_system(client, ship["id"], "hull", "Hull", category="structural")

        resp = await client.get(f"/api/system-states?ship_id={ship['id']}&category=power")
        assert resp.status_code == 200
        assert len(resp.json()) == 1
        assert resp.json()[0]["name"] == "Reactor"

    async def test_get_system_state(self, client, ship):
        await create_system(client, ship["id"], "reactor", "Main Reactor")
        resp = await client.get("/api/system-states/reactor")
        assert resp.status_code == 200
        assert resp.json()["name"] == "Main Reactor"

    async def test_get_system_state_not_found(self, client):
        resp = await client.get("/api/system-states/nonexistent")
        assert resp.status_code == 404

    async def test_delete_system_state(self, client, ship):
        await create_system(client, ship["id"], "reactor", "Reactor")
        resp = await client.delete("/api/system-states/reactor")
        assert resp.status_code == 200

        resp = await client.get("/api/system-states/reactor")
        assert resp.status_code == 404

    async def test_deleting_a_system_removes_it_from_what_depended_on_it(self, client, ship):
        # Given a system and an asset that each depend on two systems
        for system_id in ("reactor", "coolant"):
            await create_system(client, ship["id"], system_id, system_id)
        both = ["reactor", "coolant"]
        await create_system(client, ship["id"], "engine", "Engine", depends_on=both)
        resp = await client.post(
            "/api/assets",
            json={"ship_id": ship["id"], "name": "Lance", "asset_type": "energy_weapon", "depends_on": both},
        )
        assert resp.status_code == 200, resp.text
        asset_url = f"/api/assets/{resp.json()['id']}"

        # When one of the two is deleted
        assert (await client.delete("/api/system-states/reactor")).status_code == 200

        # Then only the other is left, and saving the list again works
        for url in ("/api/system-states/engine", asset_url):
            left = (await client.get(url)).json()["depends_on"]
            assert left == ["coolant"]
            assert (await client.patch(url, json={"depends_on": left})).status_code == 200

    async def test_delete_not_found(self, client):
        resp = await client.delete("/api/system-states/nonexistent")
        assert resp.status_code == 404


class TestStatusCalculation:
    async def test_update_status_sets_value(self, client, ship):
        """Updating status only should auto-calculate value."""
        await create_system(client, ship["id"], "reactor", "Reactor")

        resp = await client.patch(
            "/api/system-states/reactor?emit_event=false",
            json={"status": "degraded"},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "degraded"
        # Value should be set to max of degraded range (79% of 100)
        assert data["value"] == 79.0

    async def test_update_value_sets_status(self, client, ship):
        """Updating value only should auto-calculate status."""
        await create_system(client, ship["id"], "hull", "Hull")

        resp = await client.patch(
            "/api/system-states/hull?emit_event=false",
            json={"value": 50},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["value"] == 50
        assert data["status"] == "compromised"  # 40-59%

    async def test_update_both_manual_override(self, client, ship):
        """Updating both status and value should use both as-is."""
        await create_system(client, ship["id"], "reactor", "Reactor")

        resp = await client.patch(
            "/api/system-states/reactor?emit_event=false",
            json={"status": "offline", "value": 50},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "offline"
        assert data["value"] == 50

    async def test_status_thresholds(self, client, ship):
        """Test all status threshold boundaries."""
        await create_system(client, ship["id"], "sys", "System")

        test_cases = [
            (100, "optimal"),
            (99, "operational"),
            (80, "operational"),
            (79, "degraded"),
            (60, "degraded"),
            (59, "compromised"),
            (40, "compromised"),
            (39, "critical"),
            (1, "critical"),
            (0, "destroyed"),
        ]
        for value, expected_status in test_cases:
            resp = await client.patch(
                "/api/system-states/sys?emit_event=false",
                json={"value": value},
            )
            assert resp.status_code == 200
            data = resp.json()
            assert data["status"] == expected_status, (
                f"value={value}: expected {expected_status}, got {data['status']}"
            )

    async def test_status_change_emits_event(self, client, ship):
        """Changing status should emit a status_change event by default."""
        await create_system(client, ship["id"], "reactor", "Reactor")

        await client.patch(
            "/api/system-states/reactor",
            json={"status": "critical"},
        )

        events = await client.get(f"/api/events?ship_id={ship['id']}&type=status_change")
        assert events.status_code == 200
        event_list = events.json()
        assert len(event_list) >= 1

    async def test_emit_event_false_suppresses_event(self, client, ship):
        """Setting emit_event=false should not emit events."""
        await create_system(client, ship["id"], "reactor", "Reactor")

        await client.patch(
            "/api/system-states/reactor?emit_event=false",
            json={"status": "critical"},
        )

        events = await client.get(f"/api/events?ship_id={ship['id']}&type=status_change")
        assert events.status_code == 200
        assert len(events.json()) == 0


class TestEffectiveStatus:
    async def test_standalone_effective_equals_own(self, client, ship):
        """System with no dependencies: effective_status == own status."""
        sys = await create_system(client, ship["id"], "hull", "Hull")
        assert sys["effective_status"] == sys["status"]

    async def test_parent_caps_child(self, client, ship):
        """Child effective status is capped by parent's effective status."""
        await create_system(client, ship["id"], "reactor", "Reactor")
        await create_system(client, ship["id"], "shields", "Shields", depends_on=["reactor"])

        # Degrade reactor
        await client.patch(
            "/api/system-states/reactor?emit_event=false",
            json={"status": "degraded"},
        )

        # Shields should be capped by reactor
        resp = await client.get("/api/system-states/shields")
        assert resp.status_code == 200
        shields = resp.json()
        assert shields["status"] == "optimal"  # Own status unchanged
        assert shields["effective_status"] == "degraded"  # Capped by reactor
        assert shields["limiting_parent"]["id"] == "reactor"

    async def test_cascade_through_chain(self, client, ship):
        """Status cascades through a chain: reactor -> power_grid -> shields."""
        await create_system(client, ship["id"], "reactor", "Reactor")
        await create_system(client, ship["id"], "power", "Power Grid", depends_on=["reactor"])
        await create_system(client, ship["id"], "shields", "Shields", depends_on=["power"])

        # Degrade reactor at top of chain
        await client.patch(
            "/api/system-states/reactor?emit_event=false",
            json={"status": "critical"},
        )

        # Both downstream systems should be capped
        power = (await client.get("/api/system-states/power")).json()
        assert power["effective_status"] == "critical"

        shields = (await client.get("/api/system-states/shields")).json()
        assert shields["effective_status"] == "critical"

    async def test_worst_parent_wins(self, client, ship):
        """When a system has multiple parents, the worst one caps it."""
        await create_system(client, ship["id"], "reactor", "Reactor")
        await create_system(client, ship["id"], "cooling", "Cooling")
        await create_system(
            client,
            ship["id"],
            "shields",
            "Shields",
            depends_on=["reactor", "cooling"],
        )

        # Only degrade cooling
        await client.patch(
            "/api/system-states/cooling?emit_event=false",
            json={"status": "compromised"},
        )

        shields = (await client.get("/api/system-states/shields")).json()
        assert shields["effective_status"] == "compromised"
        assert shields["limiting_parent"]["id"] == "cooling"


class TestBulkReset:
    async def test_reset_all(self, client, ship):
        """Reset all systems to operational."""
        await create_system(client, ship["id"], "reactor", "Reactor", status="critical", value=10)
        await create_system(client, ship["id"], "hull", "Hull", status="degraded", value=60)

        resp = await client.post(
            "/api/system-states/bulk-reset",
            json={
                "ship_id": ship["id"],
                "reset_all": True,
                "systems": [],
                "emit_event": False,
            },
        )
        assert resp.status_code == 200
        result = resp.json()
        assert result["systems_reset"] == 2

        # Verify both are now operational
        systems = (await client.get(f"/api/system-states?ship_id={ship['id']}")).json()
        for s in systems:
            assert s["status"] == "operational"

    async def test_reset_specific_systems(self, client, ship):
        """Reset specific systems with custom targets."""
        await create_system(client, ship["id"], "reactor", "Reactor", status="critical", value=10)
        await create_system(client, ship["id"], "hull", "Hull", status="destroyed", value=0)

        resp = await client.post(
            "/api/system-states/bulk-reset",
            json={
                "ship_id": ship["id"],
                "reset_all": False,
                "systems": [
                    {"system_id": "reactor", "target_status": "optimal"},
                ],
                "emit_event": False,
            },
        )
        assert resp.status_code == 200
        result = resp.json()
        assert result["systems_reset"] == 1

        # Reactor should be optimal, hull still destroyed
        reactor = (await client.get("/api/system-states/reactor")).json()
        assert reactor["status"] == "optimal"

        hull = (await client.get("/api/system-states/hull")).json()
        assert hull["status"] == "destroyed"

    async def test_reset_emits_event(self, client, ship):
        await create_system(client, ship["id"], "reactor", "Reactor", status="critical", value=10)

        await client.post(
            "/api/system-states/bulk-reset",
            json={
                "ship_id": ship["id"],
                "reset_all": True,
                "systems": [],
                "emit_event": True,
            },
        )

        events = (await client.get(f"/api/events?ship_id={ship['id']}&type=all_clear")).json()
        assert len(events) >= 1

    async def test_reset_with_target_value(self, client, ship):
        """Reset a system to a specific value (not status)."""
        await create_system(client, ship["id"], "hull", "Hull", status="critical", value=10)

        resp = await client.post(
            "/api/system-states/bulk-reset",
            json={
                "ship_id": ship["id"],
                "reset_all": False,
                "systems": [
                    {"system_id": "hull", "target_value": 75},
                ],
                "emit_event": False,
            },
        )
        assert resp.status_code == 200
        assert resp.json()["systems_reset"] == 1

        hull = (await client.get("/api/system-states/hull")).json()
        assert hull["value"] == 75
        assert hull["status"] == "degraded"  # 75% => degraded

    async def test_reset_nonexistent_system(self, client, ship):
        """Resetting a nonexistent system should produce an error."""
        resp = await client.post(
            "/api/system-states/bulk-reset",
            json={
                "ship_id": ship["id"],
                "reset_all": False,
                "systems": [
                    {"system_id": "nonexistent", "target_status": "optimal"},
                ],
                "emit_event": False,
            },
        )
        assert resp.status_code == 200
        result = resp.json()
        assert result["systems_reset"] == 0
        assert any("not found" in e.lower() for e in result["errors"])

    async def test_reset_invalid_status(self, client, ship):
        """Resetting with an invalid status should produce an error."""
        await create_system(client, ship["id"], "hull", "Hull")

        resp = await client.post(
            "/api/system-states/bulk-reset",
            json={
                "ship_id": ship["id"],
                "reset_all": False,
                "systems": [
                    {"system_id": "hull", "target_status": "invalid_status"},
                ],
                "emit_event": False,
            },
        )
        assert resp.status_code == 200
        result = resp.json()
        assert result["systems_reset"] == 0
        assert any("invalid" in e.lower() for e in result["errors"])

    async def test_reset_no_event_when_disabled(self, client, ship):
        """emit_event=False should not emit all_clear events."""
        await create_system(client, ship["id"], "reactor", "Reactor", status="critical", value=10)

        await client.post(
            "/api/system-states/bulk-reset",
            json={
                "ship_id": ship["id"],
                "reset_all": True,
                "systems": [],
                "emit_event": False,
            },
        )

        events = (await client.get(f"/api/events?ship_id={ship['id']}&type=all_clear")).json()
        assert len(events) == 0


class TestCascadeEvents:
    async def test_cascade_event_emitted_on_parent_degrade(self, client, ship):
        """When a parent degrades, cascade_failure events should be emitted for capped children."""
        await create_system(client, ship["id"], "reactor", "Reactor")
        await create_system(client, ship["id"], "shields", "Shields", depends_on=["reactor"])

        # Degrade reactor with event emission enabled
        await client.patch(
            "/api/system-states/reactor",
            json={"status": "critical"},
        )

        events = (await client.get(f"/api/events?ship_id={ship['id']}&type=cascade_failure")).json()
        assert len(events) >= 1
        assert any("Shields" in e["message"] for e in events)

    async def test_cascade_alert_is_not_repeated(self, client, ship):
        """An unrelated change, or a recovery, must not repeat alerts for systems already capped."""
        await create_system(client, ship["id"], "reactor", "Reactor")
        await create_system(client, ship["id"], "hull", "Hull")
        await create_system(client, ship["id"], "shields", "Shields", depends_on=["reactor"])

        async def alerts_after(system, status):
            await client.patch(f"/api/system-states/{system}", json={"status": status})
            events = (await client.get(f"/api/events?ship_id={ship['id']}&type=cascade_failure")).json()
            return [e["data"]["effective_status"] for e in events]

        assert await alerts_after("reactor", "compromised") == ["compromised"]
        assert await alerts_after("hull", "critical") == ["compromised"]
        assert await alerts_after("reactor", "degraded") == ["compromised"]
        # A further loss is news
        assert sorted(await alerts_after("reactor", "critical")) == ["compromised", "critical"]

    async def test_no_cascade_event_without_dependencies(self, client, ship):
        """Systems without dependencies should not trigger cascade events."""
        await create_system(client, ship["id"], "hull", "Hull")
        await create_system(client, ship["id"], "shields", "Shields")

        await client.patch(
            "/api/system-states/hull",
            json={"status": "critical"},
        )

        events = (await client.get(f"/api/events?ship_id={ship['id']}&type=cascade_failure")).json()
        assert len(events) == 0


class TestUpdateBranches:
    async def test_update_depends_on(self, client, ship):
        """Updating depends_on should serialize to JSON."""
        await create_system(client, ship["id"], "reactor", "Reactor")
        await create_system(client, ship["id"], "shields", "Shields")

        resp = await client.patch(
            "/api/system-states/shields?emit_event=false",
            json={"depends_on": ["reactor"]},
        )
        assert resp.status_code == 200
        assert "reactor" in resp.json()["depends_on"]

    async def test_update_name(self, client, ship):
        await create_system(client, ship["id"], "reactor", "Reactor")

        resp = await client.patch(
            "/api/system-states/reactor?emit_event=false",
            json={"name": "Main Reactor"},
        )
        assert resp.status_code == 200
        assert resp.json()["name"] == "Main Reactor"

    async def test_update_category(self, client, ship):
        await create_system(client, ship["id"], "reactor", "Reactor")

        resp = await client.patch(
            "/api/system-states/reactor?emit_event=false",
            json={"category": "power"},
        )
        assert resp.status_code == 200
        assert resp.json()["category"] == "power"

    async def test_update_max_value(self, client, ship):
        await create_system(client, ship["id"], "reactor", "Reactor")

        resp = await client.patch(
            "/api/system-states/reactor?emit_event=false",
            json={"max_value": 200},
        )
        assert resp.status_code == 200
        assert resp.json()["max_value"] == 200

    async def test_update_not_found(self, client):
        resp = await client.patch(
            "/api/system-states/nonexistent?emit_event=false",
            json={"name": "x"},
        )
        assert resp.status_code == 404

    async def test_update_offline_sets_value_zero(self, client, ship):
        """Setting status to offline should set value to 0."""
        await create_system(client, ship["id"], "reactor", "Reactor")

        resp = await client.patch(
            "/api/system-states/reactor?emit_event=false",
            json={"status": "offline"},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "offline"
        assert data["value"] == 0


class TestCustomThresholds:
    """Tests for custom status thresholds (discrete value systems)."""

    async def test_create_with_thresholds(self, client, ship):
        """Create a system with custom thresholds."""
        thresholds = {
            "optimal": 6,
            "operational": 5,
            "degraded": 4,
            "compromised": 3,
            "critical": 1,
            "destroyed": 0,
        }
        payload = {
            "id": "hull",
            "ship_id": ship["id"],
            "name": "Hull",
            "value": 6,
            "max_value": 6,
            "status": "optimal",
            "status_thresholds": thresholds,
        }
        resp = await client.post("/api/system-states", json=payload)
        assert resp.status_code == 200
        data = resp.json()
        assert data["status_thresholds"] == thresholds

    async def test_update_value_uses_custom_thresholds(self, client, ship):
        """Updating value with custom thresholds should use those thresholds."""
        thresholds = {
            "optimal": 6,
            "operational": 5,
            "degraded": 4,
            "compromised": 3,
            "critical": 1,
            "destroyed": 0,
        }
        payload = {
            "id": "hull",
            "ship_id": ship["id"],
            "name": "Hull",
            "value": 6,
            "max_value": 6,
            "status": "optimal",
            "status_thresholds": thresholds,
        }
        await client.post("/api/system-states", json=payload)

        # Test various values map to correct statuses
        test_cases = [
            (6, "optimal"),
            (5, "operational"),
            (4, "degraded"),
            (3, "compromised"),
            (2, "critical"),
            (1, "critical"),
            (0, "destroyed"),
        ]
        for value, expected_status in test_cases:
            resp = await client.patch(
                "/api/system-states/hull?emit_event=false",
                json={"value": value},
            )
            assert resp.status_code == 200
            data = resp.json()
            assert data["status"] == expected_status, (
                f"value={value}: expected {expected_status}, got {data['status']}"
            )

    async def test_update_status_uses_custom_thresholds(self, client, ship):
        """Updating status with custom thresholds should set value to threshold."""
        thresholds = {
            "optimal": 6,
            "operational": 5,
            "degraded": 4,
            "compromised": 3,
            "critical": 1,
            "destroyed": 0,
        }
        payload = {
            "id": "hull",
            "ship_id": ship["id"],
            "name": "Hull",
            "value": 6,
            "max_value": 6,
            "status": "optimal",
            "status_thresholds": thresholds,
        }
        await client.post("/api/system-states", json=payload)

        # Setting status should set value to threshold
        resp = await client.patch(
            "/api/system-states/hull?emit_event=false",
            json={"status": "degraded"},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "degraded"
        assert data["value"] == 4  # Threshold for degraded

    async def test_update_thresholds(self, client, ship):
        """Update thresholds on existing system."""
        await create_system(client, ship["id"], "hull", "Hull", max_value=6, value=6)

        thresholds = {
            "optimal": 6,
            "operational": 4,
            "degraded": 2,
            "destroyed": 0,
        }
        resp = await client.patch(
            "/api/system-states/hull?emit_event=false",
            json={"status_thresholds": thresholds},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["status_thresholds"] == thresholds

    async def test_clear_thresholds_reverts_to_percentage(self, client, ship):
        """Setting thresholds to null should revert to percentage-based calculation."""
        thresholds = {"optimal": 6, "operational": 5, "destroyed": 0}
        payload = {
            "id": "hull",
            "ship_id": ship["id"],
            "name": "Hull",
            "value": 5,
            "max_value": 6,
            "status": "operational",
            "status_thresholds": thresholds,
        }
        await client.post("/api/system-states", json=payload)

        # Clear thresholds
        resp = await client.patch(
            "/api/system-states/hull?emit_event=false",
            json={"status_thresholds": None},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["status_thresholds"] is None

        # Now update value - should use percentage-based calculation
        # 5/6 = 83% = operational (percentage-based)
        resp = await client.patch(
            "/api/system-states/hull?emit_event=false",
            json={"value": 5},
        )
        assert resp.status_code == 200
        data = resp.json()
        # 83% is operational in percentage-based system
        assert data["status"] == "operational"

    async def test_bulk_reset_with_custom_thresholds(self, client, ship):
        """Bulk reset should use custom thresholds when calculating values."""
        thresholds = {
            "optimal": 6,
            "operational": 5,
            "degraded": 4,
            "compromised": 3,
            "critical": 1,
            "destroyed": 0,
        }
        payload = {
            "id": "hull",
            "ship_id": ship["id"],
            "name": "Hull",
            "value": 2,
            "max_value": 6,
            "status": "critical",
            "status_thresholds": thresholds,
        }
        await client.post("/api/system-states", json=payload)

        # Reset to operational
        resp = await client.post(
            "/api/system-states/bulk-reset",
            json={
                "ship_id": ship["id"],
                "reset_all": False,
                "systems": [{"system_id": "hull", "target_status": "operational"}],
                "emit_event": False,
            },
        )
        assert resp.status_code == 200

        hull = (await client.get("/api/system-states/hull")).json()
        assert hull["status"] == "operational"
        assert hull["value"] == 5  # Threshold for operational

    async def test_partial_thresholds(self, client, ship):
        """System with partial thresholds (not all statuses defined)."""
        thresholds = {
            "optimal": 3,
            "operational": 2,
            "destroyed": 0,
        }
        payload = {
            "id": "shields",
            "ship_id": ship["id"],
            "name": "Shields",
            "value": 3,
            "max_value": 3,
            "status": "optimal",
            "status_thresholds": thresholds,
        }
        resp = await client.post("/api/system-states", json=payload)
        assert resp.status_code == 200

        # Test value=1 should fall through to destroyed (no threshold between 2 and 0)
        resp = await client.patch(
            "/api/system-states/shields?emit_event=false",
            json={"value": 1},
        )
        assert resp.status_code == 200
        # Value 1 is >= 0 (destroyed threshold) but < 2 (operational)
        # So it should be destroyed
        assert resp.json()["status"] == "destroyed"


class TestValueMaxValidation:
    """Tests for value <= max_value validation."""

    async def test_create_value_exceeds_max_fails(self, client, ship):
        """Creating a system with value > max_value should fail."""
        resp = await client.post(
            "/api/system-states",
            json={
                "id": "test",
                "ship_id": ship["id"],
                "name": "Test",
                "value": 100,
                "max_value": 10,
            },
        )
        assert resp.status_code == 422

    async def test_update_value_exceeds_max_clamps(self, client, ship):
        """Updating value above max_value should clamp to max."""
        await create_system(client, ship["id"], "test", "Test", max_value=10, value=5)

        resp = await client.patch(
            "/api/system-states/test?emit_event=false",
            json={"value": 100},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["value"] == 10  # Clamped to max
        assert data["status"] == "optimal"

    async def test_update_value_below_zero_clamps(self, client, ship):
        """Updating value below 0 should clamp to 0."""
        await create_system(client, ship["id"], "test", "Test", max_value=10, value=5)

        resp = await client.patch(
            "/api/system-states/test?emit_event=false",
            json={"value": -50},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["value"] == 0  # Clamped to 0
        assert data["status"] == "destroyed"

    async def test_update_max_below_value_clamps(self, client, ship):
        """Updating max_value below current value should clamp value to new max."""
        await create_system(client, ship["id"], "test", "Test", max_value=100, value=50)

        resp = await client.patch(
            "/api/system-states/test?emit_event=false",
            json={"max_value": 10},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["max_value"] == 10
        assert data["value"] == 10  # Clamped to new max
        assert data["status"] == "optimal"  # 10/10 = 100%

    async def test_create_value_equals_max_succeeds(self, client, ship):
        """Creating a system with value == max_value should succeed."""
        resp = await client.post(
            "/api/system-states",
            json={
                "id": "test",
                "ship_id": ship["id"],
                "name": "Test",
                "value": 10,
                "max_value": 10,
            },
        )
        assert resp.status_code == 200

    async def test_update_value_equals_max_succeeds(self, client, ship):
        """Updating value to equal max_value should succeed."""
        await create_system(client, ship["id"], "test", "Test", max_value=10, value=5)

        resp = await client.patch(
            "/api/system-states/test?emit_event=false",
            json={"value": 10},
        )
        assert resp.status_code == 200


class TestDependencyValidation:
    async def test_reject_self_dependency(self, client, ship):
        await create_system(client, ship["id"], "reactor", "Reactor")
        resp = await client.patch("/api/system-states/reactor", json={"depends_on": ["reactor"]})
        assert resp.status_code == 400

    async def test_reject_cycle(self, client, ship):
        await create_system(client, ship["id"], "reactor", "Reactor")
        await create_system(client, ship["id"], "power", "Power Grid", depends_on=["reactor"])
        await create_system(client, ship["id"], "shields", "Shields", depends_on=["power"])
        resp = await client.patch("/api/system-states/reactor", json={"depends_on": ["shields"]})
        assert resp.status_code == 400
        # The bad dependency was not saved and the list still loads
        resp = await client.get(f"/api/system-states?ship_id={ship['id']}")
        assert resp.status_code == 200

    async def test_reject_unknown_parent_on_create(self, client, ship):
        resp = await client.post(
            "/api/system-states",
            json={"id": "shields", "ship_id": ship["id"], "name": "Shields", "depends_on": ["nope"]},
        )
        assert resp.status_code == 400

    async def test_legacy_cycle_does_not_crash(self, client, ship, db):
        await create_system(client, ship["id"], "a", "A")
        await create_system(client, ship["id"], "b", "B", depends_on=["a"])
        # Simulate pre-validation data containing a cycle
        await db.execute("UPDATE system_states SET depends_on = '[\"b\"]' WHERE id = 'a'")
        await db.commit()
        resp = await client.get(f"/api/system-states?ship_id={ship['id']}")
        assert resp.status_code == 200


class TestThresholdBounds:
    THRESHOLDS = {"optimal": 50, "operational": 40, "degraded": 20, "critical": 5}

    def test_shared_validator(self):
        validate_thresholds(None, 10)
        validate_thresholds(self.THRESHOLDS)
        validate_thresholds(self.THRESHOLDS, 50)
        with pytest.raises(ValueError, match="cannot exceed max_value"):
            validate_thresholds(self.THRESHOLDS, 49)
        with pytest.raises(ValueError, match="descending"):
            validate_thresholds({"optimal": 1, "critical": 2})
        with pytest.raises(ValueError, match="Invalid status key"):
            validate_thresholds({"offline": 1})

    async def test_create_rejects_threshold_above_max(self, client, ship):
        payload = {
            "id": "t1",
            "ship_id": ship["id"],
            "name": "Hull",
            "value": 30,
            "max_value": 40,
            "status_thresholds": self.THRESHOLDS,
        }
        resp = await client.post("/api/system-states", json=payload)
        assert resp.status_code == 422
        assert "cannot exceed max_value" in resp.text

        payload["max_value"] = 50
        resp = await client.post("/api/system-states", json=payload)
        assert resp.status_code == 200, resp.text

    async def test_patch_thresholds_checked_against_stored_max(self, client, ship):
        await create_system(client, ship["id"], "t2", "Hull", value=30, max_value=40)
        resp = await client.patch("/api/system-states/t2", json={"status_thresholds": self.THRESHOLDS})
        assert resp.status_code == 422
        assert "cannot exceed max_value" in resp.text

        resp = await client.patch(
            "/api/system-states/t2", json={"status_thresholds": self.THRESHOLDS, "max_value": 60}
        )
        assert resp.status_code == 200, resp.text

    async def test_patch_max_checked_against_stored_thresholds(self, client, ship):
        await create_system(client, ship["id"], "t3", "Hull", value=30, max_value=100)
        resp = await client.patch("/api/system-states/t3", json={"status_thresholds": self.THRESHOLDS})
        assert resp.status_code == 200, resp.text

        resp = await client.patch("/api/system-states/t3", json={"max_value": 45})
        assert resp.status_code == 422
        assert "cannot exceed max_value" in resp.text

        # Clearing thresholds in the same request makes the smaller max valid
        resp = await client.patch("/api/system-states/t3", json={"max_value": 45, "status_thresholds": None})
        assert resp.status_code == 200, resp.text
        assert resp.json()["max_value"] == 45

    async def test_patch_same_body_bounds(self, client, ship):
        await create_system(client, ship["id"], "t4", "Hull", value=10, max_value=100)
        resp = await client.patch(
            "/api/system-states/t4", json={"status_thresholds": self.THRESHOLDS, "max_value": 20}
        )
        assert resp.status_code == 422
