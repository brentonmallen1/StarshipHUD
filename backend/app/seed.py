"""
Seed data for ship setup.

Provides functions to create ships with optional demo data.
"""

import json
import uuid
from datetime import UTC, datetime
from typing import Literal

import aiosqlite
from nanoid import generate

from app.services.events import emit_event

# 5-char alphanumeric nanoid (URL-safe, no ambiguous chars)
NANOID_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz"


def generate_ship_id() -> str:
    """Generate a 5-character nanoid for ship IDs."""
    return generate(NANOID_ALPHABET, 5)


async def seed_database(db: aiosqlite.Connection):
    """Seed the database with the ISV Constellation starter ship on first boot."""
    await create_ship_with_seed(
        db=db,
        # ship_id is intentionally omitted - will be auto-generated as UUID
        ship_name="ISV Constellation",
        seed_type="full",
        ship_class="Horizon-class Explorer",
        registry="ISV-7742",
        description="A versatile deep-space exploration vessel with modular systems.",
        attributes={
            "reputation": 75,
            "morale": "steady",
            "crew_count": 42,
        },
    )


async def create_ship_with_seed(
    db: aiosqlite.Connection,
    ship_name: str,
    seed_type: Literal["blank", "full"],
    ship_id: str | None = None,
    ship_class: str | None = None,
    registry: str | None = None,
    description: str | None = None,
    attributes: dict | None = None,
) -> str:
    """
    Create a new ship with optional seed data.

    Args:
        db: Database connection
        ship_name: Display name for the ship
        seed_type: "blank" for empty ship, "full" for demo data
        ship_id: Unique identifier (generated UUID if not provided)
        ship_class: Ship class/type
        registry: Ship registry number
        description: Ship description
        attributes: Additional ship attributes as JSON

    Returns:
        The created ship's ID
    """
    now = datetime.now(UTC).isoformat()

    # Generate ship ID if not provided (5-char nanoid)
    if ship_id is None:
        ship_id = generate_ship_id()

    # Default attributes
    if attributes is None:
        attributes = {}

    # Create ship record
    await db.execute(
        """
        INSERT INTO ships (id, name, ship_class, registry, description, attributes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            ship_id,
            ship_name,
            ship_class,
            registry,
            description,
            json.dumps(attributes),
            now,
            now,
        ),
    )

    # Create posture state (required for all ships)
    await db.execute(
        """
        INSERT INTO posture_state (ship_id, posture, posture_set_at, posture_set_by, roe, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (
            ship_id,
            "green",
            now,
            "system",
            json.dumps(
                {
                    "weapons_safeties": "on",
                    "comms_broadcast": "open",
                    "transponder": "active",
                    "sensor_emissions": "standard",
                }
            ),
            now,
        ),
    )

    # Create glitch state (required for all ships)
    await db.execute(
        "INSERT INTO glitch_state (ship_id, intensity, panel_overrides, updated_at) VALUES (?, ?, ?, ?)",
        (ship_id, 0, "{}", now),
    )

    # If blank seed, we're done
    if seed_type == "blank":
        await db.commit()
        print(f"Created blank ship: {ship_name} ({ship_id})")
        return ship_id

    # Full seed: create all demo data
    await _seed_full_ship_data(db, ship_id, ship_name, now)

    await db.commit()
    print(f"Created ship with full seed: {ship_name} ({ship_id})")
    return ship_id


async def _seed_full_ship_data(
    db: aiosqlite.Connection,
    ship_id: str,
    ship_name: str,
    now: str,
):
    """Seed full demo data for a ship."""

    # Create system categories
    # Format: (id_suffix, name, color, sort_order)
    system_categories = [
        ("power", "Power", "#00ffcc", 0),
        ("propulsion", "Propulsion", "#3fb950", 1),
        ("sensors", "Sensors", "#8957e5", 2),
        ("communications", "Communications", "#d4a72c", 3),
        ("life_support", "Life Support", "#238636", 4),
        ("structure", "Structure", "#6e7681", 5),
        ("defense", "Defense", "#f85149", 6),
    ]

    category_ids = {}  # Map category name to full ID
    for cat_id, name, color, sort_order in system_categories:
        full_cat_id = f"{ship_id}_{cat_id}"
        category_ids[cat_id] = full_cat_id
        await db.execute(
            """
            INSERT INTO system_categories (id, ship_id, name, color, sort_order, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (full_cat_id, ship_id, name, color, sort_order, now, now),
        )

    # Create system states with dependencies
    # Format: (id, name, status, value, max_val, unit, category, depends_on)
    systems = [
        ("reactor", "Reactor Core", "optimal", 100, 100, "%", "power", []),
        ("power_grid", "Power Grid", "operational", 95, 100, "%", "power", ["reactor"]),
        (
            "engines",
            "Main Engines",
            "optimal",
            100,
            100,
            "%",
            "propulsion",
            ["power_grid"],
        ),
        ("fuel", "Fuel Reserves", "operational", 85, 100, "%", "propulsion", []),
        (
            "lr_sensors",
            "Long-Range Sensors",
            "optimal",
            100,
            100,
            "%",
            "sensors",
            ["power_grid"],
        ),
        (
            "sr_sensors",
            "Short-Range Sensors",
            "optimal",
            100,
            100,
            "%",
            "sensors",
            ["power_grid"],
        ),
        ("comms", "Comms Array", "operational", 100, 100, "%", "communications", ["power_grid"]),
        (
            "encryption",
            "Encryption Module",
            "optimal",
            100,
            100,
            "%",
            "communications",
            ["comms"],
        ),
        (
            "atmo",
            "Atmosphere Recyclers",
            "optimal",
            100,
            100,
            "%",
            "life_support",
            ["power_grid"],
        ),
        (
            "gravity",
            "Gravity Generators",
            "optimal",
            100,
            100,
            "%",
            "life_support",
            ["power_grid"],
        ),
        ("hull", "Hull Integrity", "optimal", 100, 100, "%", "structure", []),
        ("shields", "Shields", "optimal", 100, 100, "%", "defense", ["power_grid"]),
        (
            "point_defense",
            "Point Defense",
            "optimal",
            100,
            100,
            "%",
            "defense",
            ["power_grid"],
        ),
    ]

    for sys_id, name, status, value, max_val, unit, category, depends_on in systems:
        # Use ship_id prefix to ensure unique IDs per ship
        full_sys_id = f"{ship_id}_{sys_id}"
        # Get category_id from the category name (using category as key in category_ids dict)
        category_id = category_ids.get(category) if category else None
        await db.execute(
            """
            INSERT INTO system_states (id, ship_id, name, status, value, max_value, unit, category, category_id, depends_on, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                full_sys_id,
                ship_id,
                name,
                status,
                value,
                max_val,
                unit,
                category,
                category_id,
                json.dumps([f"{ship_id}_{dep}" for dep in depends_on] if depends_on else []),
                now,
                now,
            ),
        )

    # Create panels
    panels = [
        ("command", "Command Overview", "command", 0, "Command"),
        ("engineering", "Engineering Station", "engineering", 0, "Engineering"),
        ("sensors", "Sensor Array", "sensors", 0, "Sensors"),
        ("comms", "Communications Console", "communications", 0, "Comms"),
        ("life_support", "Environmental Control", "life_support", 0, "Life Support"),
        ("tactical", "Tactical Station", "tactical", 0, "Tactical"),
        ("operations", "Ship Operations", "operations", 0, "Operations"),
        ("cargo", "Cargo", "operations", 1, "Cargo"),
        ("admin", "GM Dashboard", "admin", 0, "GM Dashboard"),
    ]

    for slug, name, station, sort_order, desc in panels:
        # Use ship_id prefix for panel IDs
        full_panel_id = f"{ship_id}_{slug}"
        role_vis = '["player", "gm"]' if station != "admin" else '["gm"]'
        await db.execute(
            """
            INSERT INTO panels (id, ship_id, name, slug, station_group, role_visibility, sort_order, description, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (full_panel_id, ship_id, name, slug, station, role_vis, sort_order, desc, now, now),
        )

    # Create widgets for Command panel
    command_widgets = [
        ("title", 0, 0, 24, 2, {"text": "{{ship_name}} - Command"}, {}),
        (
            "posture_display",
            14,
            2,
            10,
            6,
            {},
            {},
        ),
        (
            "system_status_overview",
            14,
            8,
            10,
            10,
            {},
            {},
        ),
        (
            "ship_overview",
            0,
            2,
            7,
            16,
            {},
            {},
        ),
        (
            "crew_status",
            7,
            2,
            7,
            16,
            {},
            {},
        ),
    ]

    for wtype, x, y, w, h, config, bindings in command_widgets:
        await db.execute(
            """
            INSERT INTO widget_instances (id, panel_id, widget_type, x, y, width, height, config, bindings, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                f"{ship_id}_command",
                wtype,
                x,
                y,
                w,
                h,
                json.dumps(config),
                json.dumps(bindings),
                now,
                now,
            ),
        )

    # Create widgets for Engineering panel
    # 21 rows: the whole console fits a 1366x768 laptop at full size
    engineering_widgets = [
        ("title", 0, 0, 24, 2, {"text": "Engineering Station"}, {}),
        (
            "health_bar",
            0,
            2,
            6,
            3,
            {"title": "Reactor Core"},
            {"system_state_id": f"{ship_id}_reactor"},
        ),
        (
            "health_bar",
            6,
            2,
            6,
            3,
            {"title": "Power Grid"},
            {"system_state_id": f"{ship_id}_power_grid"},
        ),
        (
            "health_bar",
            12,
            2,
            6,
            3,
            {"title": "Main Engines"},
            {"system_state_id": f"{ship_id}_engines"},
        ),
        (
            "health_bar",
            18,
            2,
            6,
            3,
            {"title": "Fuel Reserves"},
            {"system_state_id": f"{ship_id}_fuel"},
        ),
        ("system_dependencies", 0, 5, 24, 16, {"station_filter": "engineering"}, {}),
    ]

    for wtype, x, y, w, h, config, bindings in engineering_widgets:
        await db.execute(
            """
            INSERT INTO widget_instances (id, panel_id, widget_type, x, y, width, height, config, bindings, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                f"{ship_id}_engineering",
                wtype,
                x,
                y,
                w,
                h,
                json.dumps(config),
                json.dumps(bindings),
                now,
                now,
            ),
        )

    # Create widgets for Operations panel
    # 21 rows: the whole console fits a 1366x768 laptop at full size
    operation_widgets = [
        ("title", 0, 0, 24, 2, {"text": "Operations"}, {}),
        ("holomap", 0, 2, 14, 19, {}, {}),
        ("task_queue", 14, 2, 10, 9, {}, {}),
        ("ship_log", 14, 11, 10, 10, {}, {}),
    ]

    for wtype, x, y, w, h, config, bindings in operation_widgets:
        await db.execute(
            """
            INSERT INTO widget_instances (id, panel_id, widget_type, x, y, width, height, config, bindings, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                f"{ship_id}_operations",
                wtype,
                x,
                y,
                w,
                h,
                json.dumps(config),
                json.dumps(bindings),
                now,
                now,
            ),
        )

    # Create widgets for Cargo panel
    # 21 rows: the whole console fits a 1366x768 laptop at full size
    cargo_widgets = [
        ("title", 0, 0, 24, 2, {"text": "Cargo"}, {}),
        ("cargo_bay", 0, 2, 11, 19, {}, {}),
        ("data_table", 11, 2, 13, 19, {"dataSource": "cargo"}, {}),
    ]

    for wtype, x, y, w, h, config, bindings in cargo_widgets:
        await db.execute(
            """
            INSERT INTO widget_instances (id, panel_id, widget_type, x, y, width, height, config, bindings, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                f"{ship_id}_cargo",
                wtype,
                x,
                y,
                w,
                h,
                json.dumps(config),
                json.dumps(bindings),
                now,
                now,
            ),
        )

    # Create widgets for Sensors panel
    sensors_widgets = [
        ("title", 0, 0, 24, 2, {"text": "Sensor Array"}, {}),
        (
            "status_display",
            0,
            2,
            12,
            4,
            {"title": "Long-Range Sensors"},
            {"system_state_id": f"{ship_id}_lr_sensors"},
        ),
        (
            "status_display",
            12,
            2,
            12,
            4,
            {"title": "Short-Range Sensors"},
            {"system_state_id": f"{ship_id}_sr_sensors"},
        ),
        ("contact_tracker", 0, 6, 12, 16, {}, {}),
        ("radar", 12, 6, 12, 16, {}, {}),
    ]

    for wtype, x, y, w, h, config, bindings in sensors_widgets:
        await db.execute(
            """
            INSERT INTO widget_instances (id, panel_id, widget_type, x, y, width, height, config, bindings, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                f"{ship_id}_sensors",
                wtype,
                x,
                y,
                w,
                h,
                json.dumps(config),
                json.dumps(bindings),
                now,
                now,
            ),
        )

    # Create widgets for Communications panel
    # 21 rows: the whole console fits a 1366x768 laptop at full size
    comms_widgets = [
        ("title", 0, 0, 24, 2, {"text": "Communications Console"}, {}),
        (
            "health_bar",
            0,
            2,
            6,
            3,
            {"title": "Comms Array"},
            {"system_state_id": f"{ship_id}_comms"},
        ),
        (
            "health_bar",
            6,
            2,
            6,
            3,
            {"title": "Encryption"},
            {"system_state_id": f"{ship_id}_encryption"},
        ),
        (
            "health_bar",
            12,
            2,
            6,
            3,
            {"title": "Short Range"},
            {"system_state_id": f"{ship_id}_sr_sensors"},
        ),
        (
            "health_bar",
            18,
            2,
            6,
            3,
            {"title": "Long Range"},
            {"system_state_id": f"{ship_id}_lr_sensors"},
        ),
        ("contact_tracker", 0, 5, 9, 16, {"pinnedContactIds": [f"{ship_id}_merchant_lee"]}, {}),
        (
            "transmission_console",
            9,
            5,
            15,
            16,
            {"pinnedContactIds": [f"{ship_id}_merchant_lee"]},
            {},
        ),
    ]

    for wtype, x, y, w, h, config, bindings in comms_widgets:
        await db.execute(
            """
            INSERT INTO widget_instances (id, panel_id, widget_type, x, y, width, height, config, bindings, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                f"{ship_id}_comms",
                wtype,
                x,
                y,
                w,
                h,
                json.dumps(config),
                json.dumps(bindings),
                now,
                now,
            ),
        )

    # Create widgets for Life Support panel
    life_support_widgets = [
        ("title", 0, 0, 24, 2, {"text": "Environmental Control"}, {}),
        (
            "status_display",
            0,
            4,
            8,
            4,
            {"title": "Atmosphere"},
            {"system_state_id": f"{ship_id}_atmo"},
        ),
        (
            "status_display",
            8,
            4,
            8,
            4,
            {"title": "Gravity"},
            {"system_state_id": f"{ship_id}_gravity"},
        ),
        (
            "health_bar",
            16,
            4,
            8,
            4,
            {"title": "Hull Integrity"},
            {"system_state_id": f"{ship_id}_hull"},
        ),
        ("system_dependencies", 0, 8, 24, 12, {}, {}),
    ]

    for wtype, x, y, w, h, config, bindings in life_support_widgets:
        await db.execute(
            """
            INSERT INTO widget_instances (id, panel_id, widget_type, x, y, width, height, config, bindings, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                f"{ship_id}_life_support",
                wtype,
                x,
                y,
                w,
                h,
                json.dumps(config),
                json.dumps(bindings),
                now,
                now,
            ),
        )

    # Create widgets for Tactical panel
    # 21 rows: the whole console fits a 1366x768 laptop at full size
    tactical_widgets = [
        ("title", 0, 0, 24, 2, {"text": "Tactical Station"}, {}),
        ("health_bar", 0, 2, 8, 3, {"title": "Shields"}, {"system_state_id": f"{ship_id}_shields"}),
        (
            "health_bar",
            8,
            2,
            8,
            3,
            {"title": "Hull Integrity"},
            {"system_state_id": f"{ship_id}_hull"},
        ),
        (
            "health_bar",
            16,
            2,
            8,
            3,
            {"title": "Point Defense"},
            {"system_state_id": f"{ship_id}_point_defense"},
        ),
        ("asset_display", 0, 5, 12, 6, {}, {"asset_id": f"{ship_id}_asset_plasma_lance"}),
        ("asset_display", 12, 5, 12, 6, {}, {"asset_id": f"{ship_id}_asset_torpedoes_fore"}),
        ("asset_display", 0, 11, 12, 6, {}, {"asset_id": f"{ship_id}_asset_pdc_port"}),
        ("asset_display", 12, 11, 12, 6, {}, {"asset_id": f"{ship_id}_asset_pdc_starboard"}),
        ("data_table", 0, 17, 24, 4, {"dataSource": "assets"}, {}),
    ]

    for wtype, x, y, w, h, config, bindings in tactical_widgets:
        await db.execute(
            """
            INSERT INTO widget_instances (id, panel_id, widget_type, x, y, width, height, config, bindings, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                f"{ship_id}_tactical",
                wtype,
                x,
                y,
                w,
                h,
                json.dumps(config),
                json.dumps(bindings),
                now,
                now,
            ),
        )

    # Create widgets for Admin (GM Dashboard) panel
    admin_widgets = [
        ("ship_overview", 0, 0, 12, 14, {}, {}),
        ("posture_display", 12, 0, 12, 14, {}, {}),
        ("system_status_overview", 0, 14, 12, 14, {}, {}),
        ("quick_scenarios", 12, 14, 12, 14, {}, {}),
    ]

    for wtype, x, y, w, h, config, bindings in admin_widgets:
        await db.execute(
            """
            INSERT INTO widget_instances (id, panel_id, widget_type, x, y, width, height, config, bindings, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                f"{ship_id}_admin",
                wtype,
                x,
                y,
                w,
                h,
                json.dumps(config),
                json.dumps(bindings),
                now,
                now,
            ),
        )

    # Create sample scenarios
    scenarios = [
        (
            "power_fluctuation",
            "Power Fluctuation",
            "Minor power grid instability",
            [
                {"type": "set_status", "target": f"{ship_id}_power_grid", "value": "degraded"},
                {"type": "set_value", "target": f"{ship_id}_power_grid", "value": 75},
                {
                    "type": "emit_event",
                    "data": {
                        "type": "alert",
                        "severity": "warning",
                        "message": "Power grid fluctuation detected in Section 3",
                    },
                },
            ],
        ),
        (
            "hull_breach",
            "Hull Breach - Cargo Bay",
            "Micro-meteor impact causes decompression",
            [
                {"type": "set_status", "target": f"{ship_id}_hull", "value": "compromised"},
                {"type": "set_value", "target": f"{ship_id}_hull", "value": 80},
                {
                    "type": "emit_event",
                    "data": {
                        "type": "alert",
                        "severity": "critical",
                        "message": "Hull breach detected in Cargo Bay 2!",
                    },
                },
            ],
        ),
        (
            "red_alert",
            "Red Alert",
            "Set ship to red alert posture",
            [
                {"type": "set_posture", "value": "red"},
                {
                    "type": "emit_event",
                    "data": {
                        "type": "red_alert",
                        "severity": "critical",
                        "message": "All hands to battle stations!",
                    },
                },
            ],
        ),
    ]

    for scen_id, name, desc, actions in scenarios:
        full_scen_id = f"{ship_id}_{scen_id}"
        await db.execute(
            """
            INSERT INTO scenarios (id, ship_id, name, description, actions, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (full_scen_id, ship_id, name, desc, json.dumps(actions), now, now),
        )

    # Create sample contacts
    contacts_data = [
        (
            "dock_master",
            "Station Dock Master",
            "Frontier Station Alpha",
            "neutral",
            "Dock Authority",
            "Standard docking procedures",
            '["station", "official"]',
        ),
        (
            "merchant_lee",
            "Captain Lee",
            "Independent Trader",
            "friendly",
            "Merchant Captain",
            "Reliable trader, fair prices",
            '["trader", "ally"]',
        ),
        (
            "unknown_vessel",
            "Unknown Vessel",
            None,
            "unknown",
            "Unknown",
            "Unidentified ship, no response to hails",
            '["mystery"]',
        ),
    ]

    for contact_id, name, affiliation, threat_level, role, notes, tags in contacts_data:
        full_contact_id = f"{ship_id}_{contact_id}"
        await db.execute(
            """
            INSERT INTO contacts (id, ship_id, name, affiliation, threat_level, role, notes, tags, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                full_contact_id,
                ship_id,
                name,
                affiliation,
                threat_level,
                role,
                notes,
                tags,
                now,
                now,
            ),
        )

    # Create crew members
    crew_members = [
        {
            "id": "crew_captain_zhang",
            "name": "Captain Mei Zhang",
            "role": "Captain",
            "status": "fit_for_duty",
            "player_name": None,
            "is_npc": 1,
            "notes": f"Commanding officer of {ship_name}. Former UNN Navy, 15 years experience.",
            "condition_tags": [],
        },
        {
            "id": "crew_chief_engineer",
            "name": "Chief Engineer Kowalski",
            "role": "Chief Engineer",
            "status": "fit_for_duty",
            "player_name": None,
            "is_npc": 1,
            "notes": "Responsible for reactor and propulsion systems. Known for creative solutions.",
            "condition_tags": [],
        },
        {
            "id": "crew_pilot_chen",
            "name": "Lt. David Chen",
            "role": "Pilot",
            "status": "fit_for_duty",
            "player_name": "Alex",
            "is_npc": 0,
            "notes": "Primary helmsman. Exceptional reflexes, trained in combat maneuvers.",
            "condition_tags": [],
        },
        {
            "id": "crew_medic_okonkwo",
            "name": "Dr. Amara Okonkwo",
            "role": "Chief Medical Officer",
            "status": "light_duty",
            "player_name": "Sam",
            "is_npc": 0,
            "notes": "Ship's surgeon and medical lead. Currently recovering from minor injury.",
            "condition_tags": ["recovering"],
        },
        {
            "id": "crew_sensors_park",
            "name": "Ensign Ji-Yeon Park",
            "role": "Sensors Operator",
            "status": "fit_for_duty",
            "player_name": None,
            "is_npc": 1,
            "notes": "Fresh from the Academy. Eager and detail-oriented.",
            "condition_tags": [],
        },
        {
            "id": "crew_security_reyes",
            "name": "Sgt. Marcus Reyes",
            "role": "Security Chief",
            "status": "incapacitated",
            "player_name": None,
            "is_npc": 1,
            "notes": "Head of ship security. Currently in medical bay after EVA accident.",
            "condition_tags": ["concussed", "broken_ribs"],
        },
    ]

    for crew in crew_members:
        full_crew_id = f"{ship_id}_{crew['id']}"
        await db.execute(
            """
            INSERT INTO crew (id, ship_id, name, role, status, player_name, is_npc, notes, condition_tags, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                full_crew_id,
                ship_id,
                crew["name"],
                crew["role"],
                crew["status"],
                crew["player_name"],
                crew["is_npc"],
                crew["notes"],
                json.dumps(crew["condition_tags"]),
                now,
                now,
            ),
        )

    # Create sample sensor contact
    await db.execute(
        """
        INSERT INTO sensor_contacts (id, ship_id, label, contact_id, confidence, iff, threat, range_km, bearing_deg, vector,
                                     signal_strength, first_detected_at, last_updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            str(uuid.uuid4()),
            ship_id,
            "Contact Bravo-1",
            f"{ship_id}_unknown_vessel",
            45,
            "unknown",
            "moderate",
            12000.0,
            45.0,
            "closing, 0.2c",
            72,
            now,
            now,
        ),
    )

    # Create assets (weapons, drones, probes)
    assets = [
        {
            "id": "asset_pdc_port",
            "name": "Port PDC Array",
            "asset_type": "railgun",
            "status": "operational",
            "ammo_current": 24,
            "ammo_max": 30,
            "ammo_type": "20mm",
            "range": 5.0,
            "range_unit": "km",
            "damage": 45.0,
            "accuracy": 85.0,
            "charge_time": 0.1,
            "cooldown": 0.05,
            "fire_mode": "auto",
            "is_armed": 0,
            "is_ready": 1,
            "mount_location": "port",
        },
        {
            "id": "asset_pdc_starboard",
            "name": "Starboard PDC Array",
            "asset_type": "railgun",
            "status": "operational",
            "ammo_current": 28,
            "ammo_max": 30,
            "ammo_type": "20mm",
            "range": 5.0,
            "range_unit": "km",
            "damage": 45.0,
            "accuracy": 85.0,
            "charge_time": 0.1,
            "cooldown": 0.05,
            "fire_mode": "auto",
            "is_armed": 0,
            "is_ready": 1,
            "mount_location": "starboard",
        },
        {
            "id": "asset_plasma_lance",
            "name": "Plasma Lance Alpha",
            "asset_type": "particle_beam",
            "status": "operational",
            "ammo_current": 0,
            "ammo_max": 0,
            "ammo_type": None,
            "range": 50.0,
            "range_unit": "km",
            "damage": 850.0,
            "accuracy": 92.0,
            "charge_time": 8.0,
            "cooldown": 15.0,
            "fire_mode": "single",
            "is_armed": 0,
            "is_ready": 1,
            "mount_location": "dorsal",
        },
        {
            "id": "asset_torpedoes_fore",
            "name": "Fore Torpedo Bay",
            "asset_type": "torpedo",
            "status": "operational",
            "ammo_current": 8,
            "ammo_max": 12,
            "ammo_type": "Mk-VII",
            "range": 2000.0,
            "range_unit": "km",
            "damage": 1200.0,
            "accuracy": 78.0,
            "charge_time": 3.0,
            "cooldown": 12.0,
            "fire_mode": "burst",
            "is_armed": 0,
            "is_ready": 1,
            "mount_location": "fore",
        },
        {
            "id": "asset_drone_01",
            "name": "Scout Drone Alpha",
            "asset_type": "drone",
            "status": "operational",
            "ammo_current": 0,
            "ammo_max": 0,
            "ammo_type": None,
            "range": 500.0,
            "range_unit": "km",
            "damage": None,
            "accuracy": None,
            "charge_time": None,
            "cooldown": None,
            "fire_mode": None,
            "is_armed": 0,
            "is_ready": 1,
            "mount_location": None,
        },
        {
            "id": "asset_probe_01",
            "name": "Deep Space Probe",
            "asset_type": "probe",
            "status": "operational",
            "ammo_current": 0,
            "ammo_max": 0,
            "ammo_type": None,
            "range": 10000.0,
            "range_unit": "AU",
            "damage": None,
            "accuracy": None,
            "charge_time": None,
            "cooldown": None,
            "fire_mode": None,
            "is_armed": 0,
            "is_ready": 1,
            "mount_location": None,
        },
    ]

    for asset in assets:
        full_asset_id = f"{ship_id}_{asset['id']}"
        await db.execute(
            """
            INSERT INTO assets (
                id, ship_id, name, asset_type, status,
                ammo_current, ammo_max, ammo_type,
                range, range_unit, damage, accuracy,
                charge_time, cooldown, fire_mode,
                is_armed, is_ready, current_target,
                mount_location, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                full_asset_id,
                ship_id,
                asset["name"],
                asset["asset_type"],
                asset["status"],
                asset["ammo_current"],
                asset["ammo_max"],
                asset["ammo_type"],
                asset["range"],
                asset["range_unit"],
                asset["damage"],
                asset["accuracy"],
                asset["charge_time"],
                asset["cooldown"],
                asset["fire_mode"],
                asset["is_armed"],
                asset["is_ready"],
                None,  # current_target
                asset["mount_location"],
                now,
                now,
            ),
        )

    # Create cargo categories
    cargo_categories = [
        {"id": "cat_fuel", "name": "Fuel & Energy", "color": "#f97316"},
        {"id": "cat_life", "name": "Life Support", "color": "#22d3ee"},
        {"id": "cat_maintenance", "name": "Maintenance", "color": "#a78bfa"},
        {"id": "cat_medical", "name": "Medical", "color": "#34d399"},
        {"id": "cat_ordnance", "name": "Ordnance", "color": "#f87171"},
        {"id": "cat_trade", "name": "Trade", "color": "#fbbf24"},
    ]

    for cat in cargo_categories:
        full_cat_id = f"{ship_id}_{cat['id']}"
        await db.execute(
            """
            INSERT INTO cargo_categories (id, ship_id, name, color, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (full_cat_id, ship_id, cat["name"], cat["color"], now, now),
        )

    # Create cargo inventory with polyomino sizes
    cargo_items = [
        {
            "id": "cargo_fuel_cells",
            "name": "Fusion Fuel Cells",
            "category_id": "cat_fuel",
            "notes": "High-density deuterium fuel cells for reactor\n450 cells | $1,250/cell",
            "size_class": "large",
            "shape_variant": 0,
        },
        {
            "id": "cargo_food_rations",
            "name": "Emergency Rations",
            "category_id": "cat_life",
            "notes": "Long-term emergency food supplies\n2,800 units | $15/unit",
            "size_class": "medium",
            "shape_variant": 3,
        },
        {
            "id": "cargo_spare_parts",
            "name": "Engineering Spare Parts",
            "category_id": "cat_maintenance",
            "notes": "General mechanical and electronic components\n185 crates | $850/crate",
            "size_class": "medium",
            "shape_variant": 1,
        },
        {
            "id": "cargo_medical",
            "name": "Medical Supplies",
            "category_id": "cat_medical",
            "notes": "Trauma kits and pharmaceuticals\n95 kits | $420/kit",
            "size_class": "small",
            "shape_variant": 1,
        },
        {
            "id": "cargo_water",
            "name": "Water Reserves",
            "category_id": "cat_life",
            "notes": "Purified water for life support and reactor cooling\n12,500 liters | $5/liter",
            "size_class": "huge",
            "shape_variant": 0,
        },
        {
            "id": "cargo_ammunition",
            "name": "PDC Ammunition",
            "category_id": "cat_ordnance",
            "notes": "20mm tungsten rounds for point defense cannons\n18,000 rounds | $12/round",
            "size_class": "medium",
            "shape_variant": 0,
        },
        {
            "id": "cargo_torpedoes",
            "name": "Mk-VII Torpedoes",
            "category_id": "cat_ordnance",
            "notes": "Ship-to-ship torpedoes in storage\n4 torpedoes | $85,000/torpedo",
            "size_class": "x_small",
            "shape_variant": 0,
        },
        {
            "id": "cargo_coolant",
            "name": "Reactor Coolant",
            "category_id": "cat_fuel",
            "notes": "Specialized coolant for reactor systems\n3,200 liters | $45/liter",
            "size_class": "small",
            "shape_variant": 0,
        },
        {
            "id": "cargo_trade_goods",
            "name": "Colonial Trade Goods",
            "category_id": "cat_trade",
            "notes": "Miscellaneous goods for trade at stations\n50 containers | $2,200/container",
            "size_class": "x_large",
            "shape_variant": 1,
        },
        {
            "id": "cargo_oxygen",
            "name": "Oxygen Canisters",
            "category_id": "cat_life",
            "notes": "Compressed oxygen for life support backup\n280 canisters | $65/canister",
            "size_class": "tiny",
            "shape_variant": 0,
        },
    ]

    for cargo in cargo_items:
        full_cargo_id = f"{ship_id}_{cargo['id']}"
        full_cat_id = f"{ship_id}_{cargo['category_id']}" if cargo.get("category_id") else None
        await db.execute(
            """
            INSERT INTO cargo (
                id, ship_id, name, category_id, notes,
                size_class, shape_variant, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                full_cargo_id,
                ship_id,
                cargo["name"],
                full_cat_id,
                cargo.get("notes"),
                cargo["size_class"],
                cargo["shape_variant"],
                now,
                now,
            ),
        )

    # Create cargo bays
    cargo_bays = [
        {
            "id": "cargo_bay_main",
            "name": "Main Cargo Bay",
            "bay_size": "large",
            "width": 10,
            "height": 8,
            "sort_order": 0,
        },
        {
            "id": "cargo_bay_secondary",
            "name": "Secondary Storage",
            "bay_size": "medium",
            "width": 8,
            "height": 6,
            "sort_order": 1,
        },
    ]

    for bay in cargo_bays:
        full_bay_id = f"{ship_id}_{bay['id']}"
        await db.execute(
            """
            INSERT INTO cargo_bays (
                id, ship_id, name, bay_size, width, height, sort_order,
                created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                full_bay_id,
                ship_id,
                bay["name"],
                bay["bay_size"],
                bay["width"],
                bay["height"],
                bay["sort_order"],
                now,
                now,
            ),
        )

    # Create cargo placements (place some items in the main bay)
    cargo_placements = [
        {
            "id": "placement_fuel",
            "cargo_id": "cargo_fuel_cells",
            "bay_id": "cargo_bay_main",
            "x": 0,
            "y": 0,
            "rotation": 0,
        },
        {
            "id": "placement_rations",
            "cargo_id": "cargo_food_rations",
            "bay_id": "cargo_bay_main",
            "x": 0,
            "y": 2,
            "rotation": 0,
        },
        {
            "id": "placement_trade",
            "cargo_id": "cargo_trade_goods",
            "bay_id": "cargo_bay_main",
            "x": 4,
            "y": 2,
            "rotation": 0,
        },
        {
            "id": "placement_oxygen",
            "cargo_id": "cargo_oxygen",
            "bay_id": "cargo_bay_secondary",
            "x": 0,
            "y": 0,
            "rotation": 0,
        },
        {
            "id": "placement_medical",
            "cargo_id": "cargo_medical",
            "bay_id": "cargo_bay_secondary",
            "x": 1,
            "y": 0,
            "rotation": 0,
        },
    ]

    for placement in cargo_placements:
        full_placement_id = f"{ship_id}_{placement['id']}"
        full_cargo_id = f"{ship_id}_{placement['cargo_id']}"
        full_bay_id = f"{ship_id}_{placement['bay_id']}"
        await db.execute(
            """
            INSERT INTO cargo_placements (
                id, cargo_id, bay_id, x, y, rotation, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                full_placement_id,
                full_cargo_id,
                full_bay_id,
                placement["x"],
                placement["y"],
                placement["rotation"],
                now,
                now,
            ),
        )

    # Create holomap layers and markers
    holomap_layers = [
        {
            "id": "layer_deck_1",
            "name": "Deck 1 - Command",
            "deck_level": "1",
            "sort_order": 1,
        },
        {
            "id": "layer_deck_2",
            "name": "Deck 2 - Operations",
            "deck_level": "2",
            "sort_order": 2,
        },
        {
            "id": "layer_deck_3",
            "name": "Deck 3 - Engineering",
            "deck_level": "3",
            "sort_order": 3,
        },
        {
            "id": "layer_deck_4",
            "name": "Deck 4 - Cargo",
            "deck_level": "4",
            "sort_order": 4,
        },
    ]

    for layer in holomap_layers:
        full_layer_id = f"{ship_id}_{layer['id']}"
        await db.execute(
            """
            INSERT INTO holomap_layers (
                id, ship_id, name, image_url, deck_level, sort_order, visible, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                full_layer_id,
                ship_id,
                layer["name"],
                "placeholder",
                layer["deck_level"],
                layer["sort_order"],
                1,
                now,
                now,
            ),
        )

    holomap_markers = [
        {
            "id": "marker_bridge",
            "layer_id": "layer_deck_1",
            "type": "crew",
            "x": 0.5,
            "y": 0.15,
            "severity": None,
            "label": "Bridge",
            "description": "Command and control center",
        },
        {
            "id": "marker_sensor_station",
            "layer_id": "layer_deck_1",
            "type": "objective",
            "x": 0.25,
            "y": 0.35,
            "severity": "info",
            "label": "Sensor Array",
            "description": "Primary sensor control station",
        },
        {
            "id": "marker_cargo_hazard",
            "layer_id": "layer_deck_4",
            "type": "hazard",
            "x": 0.3,
            "y": 0.5,
            "severity": "warning",
            "label": "Unstable Cargo",
            "description": "Magnetic containment fluctuation detected in container 7-Alpha",
        },
        {
            "id": "marker_reactor",
            "layer_id": "layer_deck_3",
            "type": "objective",
            "x": 0.5,
            "y": 0.3,
            "severity": None,
            "label": "Main Reactor",
            "description": "Fusion reactor core access",
        },
        {
            "id": "marker_crew_quarters",
            "layer_id": "layer_deck_1",
            "type": "crew",
            "x": 0.5,
            "y": 0.6,
            "severity": None,
            "label": "Crew Quarters",
            "description": "Primary crew sleeping quarters",
        },
    ]

    for marker in holomap_markers:
        full_marker_id = f"{ship_id}_{marker['id']}"
        full_layer_id = f"{ship_id}_{marker['layer_id']}"
        await db.execute(
            """
            INSERT INTO holomap_markers (
                id, layer_id, type, x, y, severity, label, description,
                linked_incident_id, linked_task_id, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                full_marker_id,
                full_layer_id,
                marker["type"],
                marker["x"],
                marker["y"],
                marker["severity"],
                marker["label"],
                marker["description"],
                None,
                None,
                now,
                now,
            ),
        )

    # Create initial event
    await emit_event(
        db,
        ship_id,
        "system_boot",
        f"{ship_name} systems online. All stations nominal.",
        data={"source": "seed"},
        created_at=now,
    )

    # Create sample transmission events
    transmissions = [
        {
            "sender_name": "Station Epsilon",
            "channel": "hail",
            "encrypted": False,
            "signal_strength": 95,
            "frequency": "127.3 MHz",
            "text": f"{ship_name.split()[-1]}, this is Station Epsilon. Docking clearance approved for Bay 7. Transmitting approach vector now.",
        },
        {
            "sender_name": "ISV Normandy",
            "channel": "hail",
            "encrypted": False,
            "signal_strength": 82,
            "frequency": "127.3 MHz",
            "text": f"{ship_name.split()[-1]}, requesting formation alignment. Ready to proceed to waypoint Delta on your mark.",
        },
        {
            "sender_name": "Unknown Vessel",
            "channel": "encrypted",
            "encrypted": True,
            "signal_strength": 67,
            "frequency": "Classified",
            "text": "Come alone to the dark side of the third moon. Bring the cargo from bay two and tell your captain nothing.",
        },
        {
            "sender_name": "Deep Space Relay 7",
            "channel": "broadcast",
            "encrypted": False,
            "signal_strength": 45,
            "frequency": "Standard Beacon",
            "text": "Attention all vessels: Solar flare activity detected in sectors 7 through 12. Recommend reduced sensor emissions.",
        },
        {
            "sender_name": "Outpost Sigma",
            "channel": "distress",
            "encrypted": False,
            "signal_strength": 38,
            "frequency": "Emergency",
            "text": "Mayday, mayday! This is Outpost Sigma. Reactor breach imminent. Requesting immediate evacuation assistance. Repeat, reactor breach imminent!",
        },
    ]

    for idx, tx in enumerate(transmissions):
        await emit_event(
            db,
            ship_id,
            "transmission_received",
            f"Incoming transmission from {tx['sender_name']}",
            severity="critical" if tx["channel"] == "distress" else "info",
            data=tx,
            event_id=f"{ship_id}_tx-{idx + 1}",
            created_at=now,
        )

    # Create GM narrative log entries
    gm_log_entries = [
        {
            "severity": "info",
            "message": "Departed Station Epsilon at 0600 hours. Course set for the Kepler Expanse.",
            "transmitted": True,
        },
        {
            "severity": "info",
            "message": "Crew reports unusual readings from cargo bay 2. Investigation pending.",
            "transmitted": True,
        },
        {
            "severity": "warning",
            "message": "Unidentified signal detected bearing 127 mark 4. Origin unknown.",
            "transmitted": False,  # Draft — ready to reveal
        },
        {
            "severity": "critical",
            "message": "Emergency containment breach detected in section 14. All personnel evacuate immediately.",
            "transmitted": False,  # Draft — ready to reveal
        },
    ]

    for idx, entry in enumerate(gm_log_entries):
        await emit_event(
            db,
            ship_id,
            "log_entry",
            entry["message"],
            severity=entry["severity"],
            transmitted=entry["transmitted"],
            source="gm",
            event_id=f"{ship_id}_log-{idx + 1}",
            created_at=now,
        )

    # Sector map: demo map (inactive by default so GM sets up sprites first)
    map_id = f"{ship_id}_sector-map-1"
    await db.execute(
        """
        INSERT INTO sector_maps
        (id, ship_id, name, description, hex_size, grid_width, grid_height,
         grid_radius, background_color, grid_visible, grid_color, grid_opacity,
         bg_scale, bg_rotation, bg_offset_x, bg_offset_y,
         is_active, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            map_id,
            ship_id,
            "Kepler System",
            "The primary star system where the ISV Constellation is operating. "
            "Add sprites from the Media Library to populate the map.",
            12,      # hex_size (halved from old 24)
            60,      # grid_width (default)
            40,      # grid_height (default)
            25,      # grid_radius — hexagonal shape
            "#05080f",
            1,       # grid_visible
            "cyan",  # grid_color
            0.12,    # grid_opacity
            1.0,     # bg_scale
            0.0,     # bg_rotation
            0.0,     # bg_offset_x
            0.0,     # bg_offset_y
            0,       # inactive — GM activates when ready
            0,
            now,
            now,
        ),
    )

    # Seed GM waypoint presets (default quick waypoint slots with distinct colors)
    gm_waypoint_presets = [
        {"name": "Alpha", "color": "#ff6b6b", "symbol": "◆", "pin_order": 0},
        {"name": "Bravo", "color": "#ffd93d", "symbol": "▲", "pin_order": 1},
        {"name": "Charlie", "color": "#6bcb77", "symbol": "●", "pin_order": 2},
        {"name": "Delta", "color": "#4d96ff", "symbol": "■", "pin_order": 3},
        {"name": "Echo", "color": "#9b59b6", "symbol": "★", "pin_order": 4},
        {"name": "Foxtrot", "color": "#e17055", "symbol": "◇", "pin_order": 5},
    ]

    for preset in gm_waypoint_presets:
        preset_id = f"{ship_id}_gm-preset-{preset['pin_order']}"
        await db.execute(
            """
            INSERT INTO gm_waypoint_presets
            (id, ship_id, name, color, symbol, is_pinned, pin_order,
             text_color, background_color, show_label, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 1, ?, '#ffffff', NULL, 1, ?, ?)
            """,
            (
                preset_id,
                ship_id,
                preset["name"],
                preset["color"],
                preset["symbol"],
                preset["pin_order"],
                now,
                now,
            ),
        )

    # Seed example timers (countdown + countup + GM-only)
    from datetime import timedelta

    now_dt = datetime.fromisoformat(now.replace("Z", "+00:00"))

    # Countdown timer (player-visible, full display)
    await db.execute(
        """
        INSERT INTO timers
        (id, ship_id, label, direction, end_time, start_time, severity, scenario_id, visible, display_preset, gm_only, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            f"{ship_id}_timer-demo-1",
            ship_id,
            "Arrival at Kepler Station",
            "countdown",
            (now_dt + timedelta(minutes=45)).isoformat(),
            None,
            "info",
            None,
            1,  # visible
            "full",
            0,  # not gm_only
            now,
            now,
        ),
    )

    # Countup timer (player-visible, time-only display)
    await db.execute(
        """
        INSERT INTO timers
        (id, ship_id, label, direction, end_time, start_time, severity, scenario_id, visible, display_preset, gm_only, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            f"{ship_id}_timer-demo-2",
            ship_id,
            "Time in Hyperspace",
            "countup",
            None,
            (now_dt - timedelta(hours=2, minutes=15)).isoformat(),  # Started 2h15m ago
            "info",
            None,
            1,
            "time_only",
            0,
            now,
            now,
        ),
    )
