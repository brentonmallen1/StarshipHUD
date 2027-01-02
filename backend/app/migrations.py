"""
Versioned database migrations.

Each migration is a (version, description, async_function) tuple.
Migrations are applied in order. Each migration receives an aiosqlite connection
and runs in its own transaction, so one that fails leaves nothing behind and the
next start can try it again. Foreign keys are off while migrations run, because
rebuilding a table drops the old one, which would otherwise delete the rows that
point at it. A migration that deletes rows must therefore handle dependents itself.

An existing database is copied to ``backups/`` next to it before it is changed.

The _schema_version table tracks which migrations have been applied.
For databases created before versioning was introduced, all existing
migrations are marked as applied (LEGACY_VERSION).
"""

import random
import re
import uuid
from datetime import UTC, datetime
from pathlib import Path

import aiosqlite

from app.services.system_states import drop_dead_dependencies
from app.services.uploads import uploads_root

# All inline migrations from database.py before versioning was introduced
# are considered "legacy". Existing databases get stamped at this version.
LEGACY_VERSION = 34


async def get_current_version(db: aiosqlite.Connection) -> int:
    """Get current schema version. Returns -1 if no version table exists."""
    try:
        cursor = await db.execute("SELECT MAX(version) FROM _schema_version")
        row = await cursor.fetchone()
        return row[0] if row[0] is not None else 0
    except Exception:
        return -1  # Table doesn't exist


async def apply_migrations(db: aiosqlite.Connection) -> int:
    """Apply all pending migrations. Returns the final schema version."""
    current = await get_current_version(db)

    if current == -1:
        # Version table doesn't exist — create and stamp it in one step: an empty
        # version table would make the next start replay every legacy migration
        await db.execute("BEGIN IMMEDIATE")
        await db.execute("""
            CREATE TABLE IF NOT EXISTS _schema_version (
                version INTEGER NOT NULL,
                applied_at TEXT NOT NULL DEFAULT (datetime('now')),
                description TEXT
            )
        """)

        # Detect if this is a pre-versioning database or a fresh one
        cursor = await db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='ships'")
        has_ships = await cursor.fetchone()

        if has_ships:
            # Pre-versioning database: mark all legacy migrations as already applied
            await db.execute(
                "INSERT INTO _schema_version (version, description) VALUES (?, ?)",
                (LEGACY_VERSION, "Legacy: all pre-versioning migrations"),
            )
            await db.commit()
            print(f"[migrations] Initialized version tracking for existing database at v{LEGACY_VERSION}")
            current = LEGACY_VERSION
        else:
            # Fresh database: schema was just created with CREATE TABLE IF NOT EXISTS
            # All columns/tables already exist in the SCHEMA constant, so skip legacy migrations
            await db.execute(
                "INSERT INTO _schema_version (version, description) VALUES (?, ?)",
                (LEGACY_VERSION, "Fresh database: schema includes all legacy migrations"),
            )
            await db.commit()
            print(f"[migrations] Fresh database initialized at v{LEGACY_VERSION}")
            current = LEGACY_VERSION

    # Apply pending migrations
    pending = [(v, desc, fn) for v, desc, fn in MIGRATIONS if v > current]

    # SQLite ignores this pragma inside a transaction, so it can't be left to the migrations
    foreign_keys = (await (await db.execute("PRAGMA foreign_keys")).fetchone())[0]
    await db.execute("PRAGMA foreign_keys = OFF")
    try:
        await _run_pending(db, pending)
    finally:
        await db.execute(f"PRAGMA foreign_keys = {foreign_keys}")

    final_version = max(current, max((v for v, _, _ in MIGRATIONS), default=current))
    if pending:
        print(f"[migrations] Database is now at v{final_version}")
    else:
        print(f"[migrations] Database is up to date at v{final_version}")

    return final_version


async def _run_pending(db: aiosqlite.Connection, pending: list) -> None:
    """Apply each migration in its own transaction."""
    for version, description, migration_fn in pending:
        print(f"[migrations] Applying v{version}: {description}")
        # Explicit, because Python's sqlite3 only opens a transaction for data
        # changes: CREATE and DROP would each be permanent on their own
        await db.execute("BEGIN IMMEDIATE")
        try:
            await migration_fn(db)
            await db.execute(
                "INSERT INTO _schema_version (version, description) VALUES (?, ?)",
                (version, description),
            )
            await db.commit()
        except Exception as e:
            await db.rollback()
            raise RuntimeError(
                f"Migration v{version} ({description}) failed and was undone; the data is unchanged: {e}"
            ) from e


async def backup_before_upgrade(db: aiosqlite.Connection, db_path: Path) -> Path | None:
    """
    Copy an existing database that is about to be upgraded. Returns the copy's path.

    Call it before anything touches the schema. At most one copy is made per day and
    starting version, and it is never overwritten: a container that restarts in a loop
    because an upgrade fails must not fill the disk.
    """
    cursor = await db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ships'")
    if not await cursor.fetchone():
        return None  # brand-new database
    current = await get_current_version(db)
    if current >= MIGRATIONS[-1][0]:
        return None
    label = f"v{current}" if current > 0 else "unversioned"
    today = datetime.now(UTC).date().isoformat()
    target = db_path.parent / "backups" / f"{db_path.stem}-{today}-before-upgrade-from-{label}.db"
    if target.exists():
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    # VACUUM INTO includes changes still in the write-ahead log, which a file copy misses.
    # The rename makes sure an interrupted copy never passes for a complete one.
    partial = target.with_suffix(".partial")
    partial.unlink(missing_ok=True)
    await db.execute("VACUUM INTO ?", (str(partial),))
    partial.rename(target)
    print(f"[migrations] Copied the database to {target} before upgrading")
    return target


# ---------------------------------------------------------------------------
# Legacy migrations (v1–v34, i.e. up to and including LEGACY_VERSION)
#
# These are preserved here for reference and for the rare case where someone
# has a database that somehow missed the legacy stamp. In normal operation,
# existing databases are stamped at LEGACY_VERSION and these never run.
# New databases already have the full schema via CREATE TABLE IF NOT EXISTS.
# ---------------------------------------------------------------------------


async def _m01_events_transmitted(db: aiosqlite.Connection):
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(events)")]
    if "transmitted" not in cols:
        await db.execute("ALTER TABLE events ADD COLUMN transmitted INTEGER NOT NULL DEFAULT 1")


async def _m02_system_states_depends_on(db: aiosqlite.Connection):
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(system_states)")]
    if "depends_on" not in cols:
        await db.execute("ALTER TABLE system_states ADD COLUMN depends_on TEXT NOT NULL DEFAULT '[]'")


async def _m03_sensor_contacts_bearing_deg(db: aiosqlite.Connection):
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(sensor_contacts)")]
    if "bearing_deg" not in cols:
        await db.execute("ALTER TABLE sensor_contacts ADD COLUMN bearing_deg REAL")


async def _m04_sensor_contacts_range_km(db: aiosqlite.Connection):
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(sensor_contacts)")]
    if "range_km" not in cols:
        await db.execute("ALTER TABLE sensor_contacts ADD COLUMN range_km REAL")


async def _m05_sensor_contacts_visible(db: aiosqlite.Connection):
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(sensor_contacts)")]
    if "visible" not in cols:
        await db.execute("ALTER TABLE sensor_contacts ADD COLUMN visible INTEGER NOT NULL DEFAULT 0")


async def _m06_sensor_contacts_visible_index(db: aiosqlite.Connection):
    await db.execute("CREATE INDEX IF NOT EXISTS idx_sensor_contacts_visible ON sensor_contacts(visible)")


async def _m07_scenarios_position(db: aiosqlite.Connection):
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(scenarios)")]
    if "position" not in cols:
        await db.execute("ALTER TABLE scenarios ADD COLUMN position INTEGER NOT NULL DEFAULT 0")
        # Initialize positions based on existing name order
        await db.execute("""
            UPDATE scenarios SET position = (
                SELECT COUNT(*) FROM scenarios s2
                WHERE s2.ship_id = scenarios.ship_id AND s2.name < scenarios.name
            )
        """)


async def _m08_scenarios_position_index(db: aiosqlite.Connection):
    await db.execute("CREATE INDEX IF NOT EXISTS idx_scenarios_position ON scenarios(ship_id, position)")


async def _m09_holomap_markers_visible(db: aiosqlite.Connection):
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(holomap_markers)")]
    if "visible" not in cols:
        await db.execute("ALTER TABLE holomap_markers ADD COLUMN visible INTEGER NOT NULL DEFAULT 1")


async def _m10_assets_depends_on(db: aiosqlite.Connection):
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(assets)")]
    if "depends_on" not in cols:
        await db.execute("ALTER TABLE assets ADD COLUMN depends_on TEXT NOT NULL DEFAULT '[]'")


async def _m11_rename_widget_types(db: aiosqlite.Connection):
    cursor = await db.execute("SELECT COUNT(*) FROM widget_instances WHERE widget_type = 'invisible_spacer'")
    count = (await cursor.fetchone())[0]
    if count > 0:
        await db.execute(
            "UPDATE widget_instances SET widget_type = 'spacer_temp' WHERE widget_type = 'invisible_spacer'"
        )
        await db.execute("UPDATE widget_instances SET widget_type = 'divider' WHERE widget_type = 'spacer'")
        await db.execute("UPDATE widget_instances SET widget_type = 'spacer' WHERE widget_type = 'spacer_temp'")


async def _m12_status_fully_operational_to_optimal(db: aiosqlite.Connection):
    cursor = await db.execute("SELECT COUNT(*) FROM system_states WHERE status = 'fully_operational'")
    count = (await cursor.fetchone())[0]
    if count > 0:
        await db.execute("UPDATE system_states SET status = 'optimal' WHERE status = 'fully_operational'")

    cursor = await db.execute("SELECT COUNT(*) FROM assets WHERE status = 'fully_operational'")
    count = (await cursor.fetchone())[0]
    if count > 0:
        await db.execute("UPDATE assets SET status = 'optimal' WHERE status = 'fully_operational'")


async def _m13_recreate_system_states_for_optimal(db: aiosqlite.Connection):
    cursor = await db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='system_states'")
    row = await cursor.fetchone()
    if row and row[0]:
        table_sql = row[0]
        if "fully_operational" in table_sql and "optimal" not in table_sql:
            await db.execute("""
                CREATE TABLE system_states_new (
                    id TEXT PRIMARY KEY,
                    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
                    name TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'operational' CHECK(status IN ('optimal', 'operational', 'degraded', 'compromised', 'critical', 'destroyed', 'offline')),
                    value REAL NOT NULL DEFAULT 100,
                    max_value REAL NOT NULL DEFAULT 100,
                    unit TEXT DEFAULT '%',
                    category TEXT,
                    depends_on TEXT NOT NULL DEFAULT '[]',
                    created_at TEXT NOT NULL DEFAULT (datetime('now')),
                    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
                )
            """)
            await db.execute("""
                INSERT INTO system_states_new (id, ship_id, name, status, value, max_value, unit, category, depends_on, created_at, updated_at)
                SELECT id, ship_id, name,
                    CASE WHEN status = 'fully_operational' THEN 'optimal' ELSE status END,
                    value, max_value, unit, category, depends_on, created_at, updated_at
                FROM system_states
            """)
            await db.execute("DROP TABLE system_states")
            await db.execute("ALTER TABLE system_states_new RENAME TO system_states")
            await db.execute("CREATE INDEX IF NOT EXISTS idx_system_states_ship ON system_states(ship_id)")


async def _m14_recreate_assets_for_optimal(db: aiosqlite.Connection):
    cursor = await db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='assets'")
    row = await cursor.fetchone()
    if row and row[0]:
        table_sql = row[0]
        if "fully_operational" in table_sql and "optimal" not in table_sql:
            await db.execute("""
                CREATE TABLE assets_new (
                    id TEXT PRIMARY KEY,
                    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
                    name TEXT NOT NULL,
                    asset_type TEXT NOT NULL CHECK(asset_type IN ('energy_weapon', 'torpedo', 'missile', 'railgun', 'laser', 'particle_beam', 'drone', 'probe')),
                    status TEXT NOT NULL DEFAULT 'operational' CHECK(status IN ('optimal', 'operational', 'degraded', 'compromised', 'critical', 'destroyed', 'offline')),
                    ammo_current INTEGER NOT NULL DEFAULT 0,
                    ammo_max INTEGER NOT NULL DEFAULT 0,
                    ammo_type TEXT,
                    range REAL NOT NULL DEFAULT 0,
                    range_unit TEXT NOT NULL DEFAULT 'km',
                    damage REAL,
                    accuracy REAL,
                    charge_time REAL,
                    cooldown REAL,
                    fire_mode TEXT CHECK(fire_mode IN ('single', 'burst', 'sustained', 'auto')),
                    is_armed INTEGER NOT NULL DEFAULT 0,
                    is_ready INTEGER NOT NULL DEFAULT 1,
                    current_target TEXT,
                    mount_location TEXT CHECK(mount_location IN ('port', 'starboard', 'dorsal', 'ventral', 'fore', 'aft')),
                    created_at TEXT NOT NULL DEFAULT (datetime('now')),
                    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
                )
            """)
            await db.execute("""
                INSERT INTO assets_new
                SELECT id, ship_id, name, asset_type,
                    CASE WHEN status = 'fully_operational' THEN 'optimal' ELSE status END,
                    ammo_current, ammo_max, ammo_type, range, range_unit, damage, accuracy,
                    charge_time, cooldown, fire_mode, is_armed, is_ready, current_target,
                    mount_location, created_at, updated_at
                FROM assets
            """)
            await db.execute("DROP TABLE assets")
            await db.execute("ALTER TABLE assets_new RENAME TO assets")
            await db.execute("CREATE INDEX IF NOT EXISTS idx_assets_ship ON assets(ship_id)")
            await db.execute("CREATE INDEX IF NOT EXISTS idx_assets_type ON assets(asset_type)")


async def _m15_cargo_size_class(db: aiosqlite.Connection):
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(cargo)")]
    if "size_class" not in cols:
        await db.execute("ALTER TABLE cargo ADD COLUMN size_class TEXT NOT NULL DEFAULT 'small'")


async def _m16_cargo_shape_variant(db: aiosqlite.Connection):
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(cargo)")]
    if "shape_variant" not in cols:
        await db.execute("ALTER TABLE cargo ADD COLUMN shape_variant INTEGER NOT NULL DEFAULT 0")


async def _m17_create_cargo_bays(db: aiosqlite.Connection):
    await db.execute("""
        CREATE TABLE IF NOT EXISTS cargo_bays (
            id TEXT PRIMARY KEY,
            ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            bay_size TEXT NOT NULL DEFAULT 'medium' CHECK(bay_size IN ('small', 'medium', 'large', 'custom')),
            width INTEGER NOT NULL DEFAULT 8,
            height INTEGER NOT NULL DEFAULT 6,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
    """)
    await db.execute("CREATE INDEX IF NOT EXISTS idx_cargo_bays_ship ON cargo_bays(ship_id)")


async def _m18_create_cargo_placements(db: aiosqlite.Connection):
    await db.execute("""
        CREATE TABLE IF NOT EXISTS cargo_placements (
            id TEXT PRIMARY KEY,
            cargo_id TEXT NOT NULL REFERENCES cargo(id) ON DELETE CASCADE,
            bay_id TEXT NOT NULL REFERENCES cargo_bays(id) ON DELETE CASCADE,
            x INTEGER NOT NULL,
            y INTEGER NOT NULL,
            rotation INTEGER NOT NULL DEFAULT 0 CHECK(rotation IN (0, 90, 180, 270)),
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            UNIQUE(cargo_id)
        )
    """)
    await db.execute("CREATE INDEX IF NOT EXISTS idx_cargo_placements_bay ON cargo_placements(bay_id)")
    await db.execute("CREATE INDEX IF NOT EXISTS idx_cargo_placements_cargo ON cargo_placements(cargo_id)")


async def _m19_cargo_category_fields(db: aiosqlite.Connection):
    # Add category_id, notes, color columns
    try:
        await db.execute("ALTER TABLE cargo ADD COLUMN category_id TEXT REFERENCES cargo_categories(id)")
    except Exception:
        pass  # Column may already exist from partial migration

    try:
        await db.execute("ALTER TABLE cargo ADD COLUMN notes TEXT")
    except Exception:
        pass

    try:
        await db.execute("ALTER TABLE cargo ADD COLUMN color TEXT")
    except Exception:
        pass

    # Migrate existing category strings to cargo_categories
    cursor = await db.execute("""
        SELECT DISTINCT ship_id, category FROM cargo
        WHERE category IS NOT NULL AND category != '' AND category_id IS NULL
    """)
    rows = await cursor.fetchall()

    for row in rows:
        ship_id, category_name = row[0], row[1]
        cursor = await db.execute(
            "SELECT id FROM cargo_categories WHERE ship_id = ? AND name = ?",
            (ship_id, category_name),
        )
        existing = await cursor.fetchone()

        if existing:
            cat_id = existing[0]
        else:
            cat_id = str(uuid.uuid4())
            color = f"#{random.randint(0, 0xFFFFFF):06x}"
            await db.execute(
                """INSERT INTO cargo_categories (id, ship_id, name, color, created_at, updated_at)
                VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))""",
                (cat_id, ship_id, category_name, color),
            )

        await db.execute(
            """UPDATE cargo SET category_id = ?
            WHERE ship_id = ? AND category = ? AND category_id IS NULL""",
            (cat_id, ship_id, category_name),
        )


async def _m20_cargo_compose_notes(db: aiosqlite.Connection):
    cursor = await db.execute("""
        SELECT id, quantity, unit, value, description
        FROM cargo
        WHERE notes IS NULL AND (quantity > 0 OR value > 0 OR description IS NOT NULL)
    """)
    rows = await cursor.fetchall()

    for row in rows:
        row_id, quantity, unit, value, description = row[0], row[1], row[2], row[3], row[4]
        parts = []
        if description:
            parts.append(description)
        if quantity and quantity > 0:
            unit_str = unit or "units"
            parts.append(f"Quantity: {quantity:g} {unit_str}")
        if value and value > 0:
            parts.append(f"Value: ${value:g}/unit")

        new_notes = "\n".join(parts) if parts else None
        if new_notes:
            await db.execute("UPDATE cargo SET notes = ? WHERE id = ?", (new_notes, row_id))


async def _m21_holomap_markers_fk_on_delete(db: aiosqlite.Connection):
    """Recreate holomap_markers with ON DELETE SET NULL for incident/task refs."""
    await db.execute("""
        CREATE TABLE holomap_markers_new (
            id TEXT PRIMARY KEY,
            layer_id TEXT NOT NULL REFERENCES holomap_layers(id) ON DELETE CASCADE,
            type TEXT NOT NULL CHECK(type IN ('breach', 'fire', 'hazard', 'crew', 'objective', 'damage', 'other')),
            x REAL NOT NULL,
            y REAL NOT NULL,
            severity TEXT CHECK(severity IN ('info', 'warning', 'critical')),
            label TEXT,
            description TEXT,
            visible INTEGER NOT NULL DEFAULT 1,
            linked_incident_id TEXT REFERENCES incidents(id) ON DELETE SET NULL,
            linked_task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
    """)
    await db.execute("INSERT INTO holomap_markers_new SELECT * FROM holomap_markers")
    await db.execute("DROP TABLE holomap_markers")
    await db.execute("ALTER TABLE holomap_markers_new RENAME TO holomap_markers")
    await db.execute("CREATE INDEX IF NOT EXISTS idx_holomap_markers_layer ON holomap_markers(layer_id)")


async def _m22_events_source(db: aiosqlite.Connection):
    """Add source column to events for distinguishing system vs GM-injected entries."""
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(events)")]
    if "source" not in cols:
        await db.execute("ALTER TABLE events ADD COLUMN source TEXT NOT NULL DEFAULT 'system'")
    await db.execute("CREATE INDEX IF NOT EXISTS idx_events_source ON events(source)")


async def _m23_tasks_visible(db: aiosqlite.Connection):
    """Add visible column to tasks for draft/visible workflow."""
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(tasks)")]
    if "visible" not in cols:
        await db.execute("ALTER TABLE tasks ADD COLUMN visible INTEGER NOT NULL DEFAULT 1")


async def _m24_panels_compact_type(db: aiosqlite.Connection):
    """Add compact_type column to panels for grid compaction control."""
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(panels)")]
    if "compact_type" not in cols:
        await db.execute("ALTER TABLE panels ADD COLUMN compact_type TEXT NOT NULL DEFAULT 'vertical'")


async def _m26_sector_maps_grid_settings(db: aiosqlite.Connection):
    """Add grid display settings (visible, color, opacity) to sector_maps."""
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(sector_maps)")]
    if "grid_visible" not in cols:
        await db.execute("ALTER TABLE sector_maps ADD COLUMN grid_visible INTEGER NOT NULL DEFAULT 1")
    if "grid_color" not in cols:
        await db.execute("ALTER TABLE sector_maps ADD COLUMN grid_color TEXT NOT NULL DEFAULT 'cyan'")
    if "grid_opacity" not in cols:
        await db.execute("ALTER TABLE sector_maps ADD COLUMN grid_opacity REAL NOT NULL DEFAULT 0.15")


async def _m27_sector_map_objects_visibility_and_rotation(db: aiosqlite.Connection):
    """Recreate sector_map_objects: replace visible bool with visibility_state enum, add rotation."""
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(sector_map_objects)")]
    if "visibility_state" in cols:
        return  # already applied

    await db.execute("""
        CREATE TABLE sector_map_objects_new (
            id TEXT PRIMARY KEY,
            map_id TEXT NOT NULL REFERENCES sector_maps(id) ON DELETE CASCADE,
            sprite_id TEXT REFERENCES sector_sprites(id) ON DELETE SET NULL,
            hex_q INTEGER NOT NULL,
            hex_r INTEGER NOT NULL,
            label TEXT,
            description TEXT,
            scale REAL NOT NULL DEFAULT 1.0,
            rotation REAL NOT NULL DEFAULT 0,
            visibility_state TEXT NOT NULL DEFAULT 'visible'
                CHECK(visibility_state IN ('visible', 'hidden', 'anomaly')),
            locked INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
    """)
    await db.execute("""
        INSERT INTO sector_map_objects_new
            (id, map_id, sprite_id, hex_q, hex_r, label, description,
             scale, rotation, visibility_state, locked, created_at, updated_at)
        SELECT id, map_id, sprite_id, hex_q, hex_r, label, description,
               scale, 0,
               CASE WHEN visible = 1 THEN 'visible' ELSE 'hidden' END,
               locked, created_at, updated_at
        FROM sector_map_objects
    """)
    await db.execute("DROP TABLE sector_map_objects")
    await db.execute("ALTER TABLE sector_map_objects_new RENAME TO sector_map_objects")
    await db.execute("CREATE INDEX IF NOT EXISTS idx_sector_map_objects_map ON sector_map_objects(map_id)")


async def _m28_sector_maps_transforms_and_radius(db: aiosqlite.Connection):
    """Add background transform fields and grid_radius to sector_maps."""
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(sector_maps)")]
    if "grid_radius" not in cols:
        await db.execute("ALTER TABLE sector_maps ADD COLUMN grid_radius INTEGER NOT NULL DEFAULT 25")
    if "bg_scale" not in cols:
        await db.execute("ALTER TABLE sector_maps ADD COLUMN bg_scale REAL NOT NULL DEFAULT 1.0")
    if "bg_rotation" not in cols:
        await db.execute("ALTER TABLE sector_maps ADD COLUMN bg_rotation REAL NOT NULL DEFAULT 0")
    if "bg_offset_x" not in cols:
        await db.execute("ALTER TABLE sector_maps ADD COLUMN bg_offset_x REAL NOT NULL DEFAULT 0")
    if "bg_offset_y" not in cols:
        await db.execute("ALTER TABLE sector_maps ADD COLUMN bg_offset_y REAL NOT NULL DEFAULT 0")


async def _m29_create_sector_map_waypoints(db: aiosqlite.Connection):
    """Create sector_map_waypoints table for GM and player temporary markers."""
    await db.execute("""
        CREATE TABLE IF NOT EXISTS sector_map_waypoints (
            id TEXT PRIMARY KEY,
            map_id TEXT NOT NULL REFERENCES sector_maps(id) ON DELETE CASCADE,
            hex_q INTEGER NOT NULL,
            hex_r INTEGER NOT NULL,
            label TEXT,
            color TEXT NOT NULL DEFAULT '#ffff00',
            created_by TEXT NOT NULL DEFAULT 'gm'
                CHECK(created_by IN ('gm', 'player')),
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
    """)
    await db.execute("CREATE INDEX IF NOT EXISTS idx_sector_waypoints_map ON sector_map_waypoints(map_id)")


async def _m30_sector_maps_bg_opacity(db: aiosqlite.Connection):
    """Add bg_opacity column to sector_maps."""
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(sector_maps)")]
    if "bg_opacity" not in cols:
        await db.execute("ALTER TABLE sector_maps ADD COLUMN bg_opacity REAL NOT NULL DEFAULT 1.0")


async def _m31_create_gm_waypoint_presets(db: aiosqlite.Connection):
    """Create gm_waypoint_presets table for customizable GM waypoint slots."""
    await db.execute("""
        CREATE TABLE IF NOT EXISTS gm_waypoint_presets (
            id TEXT PRIMARY KEY,
            ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            color TEXT NOT NULL DEFAULT '#ffff00',
            symbol TEXT NOT NULL DEFAULT '◆',
            slot_index INTEGER NOT NULL CHECK(slot_index >= 0 AND slot_index <= 3),
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            UNIQUE(ship_id, slot_index)
        )
    """)
    await db.execute("CREATE INDEX IF NOT EXISTS idx_gm_waypoint_presets_ship ON gm_waypoint_presets(ship_id)")


async def _m32_enhance_gm_waypoint_presets(db: aiosqlite.Connection):
    """Add text styling and pinning columns to presets and waypoints."""
    # Add new columns to gm_waypoint_presets
    preset_cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(gm_waypoint_presets)")]

    if "is_pinned" not in preset_cols:
        await db.execute("ALTER TABLE gm_waypoint_presets ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 1")
    if "pin_order" not in preset_cols:
        await db.execute("ALTER TABLE gm_waypoint_presets ADD COLUMN pin_order INTEGER")
    if "text_color" not in preset_cols:
        await db.execute("ALTER TABLE gm_waypoint_presets ADD COLUMN text_color TEXT NOT NULL DEFAULT '#ffffff'")
    if "background_color" not in preset_cols:
        await db.execute("ALTER TABLE gm_waypoint_presets ADD COLUMN background_color TEXT")
    if "show_label" not in preset_cols:
        await db.execute("ALTER TABLE gm_waypoint_presets ADD COLUMN show_label INTEGER NOT NULL DEFAULT 1")

    # Migrate existing rows: set pin_order from slot_index
    await db.execute("UPDATE gm_waypoint_presets SET pin_order = slot_index WHERE pin_order IS NULL")

    # Add new columns to sector_map_waypoints
    wp_cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(sector_map_waypoints)")]

    if "symbol" not in wp_cols:
        await db.execute("ALTER TABLE sector_map_waypoints ADD COLUMN symbol TEXT NOT NULL DEFAULT '◆'")
    if "text_color" not in wp_cols:
        await db.execute("ALTER TABLE sector_map_waypoints ADD COLUMN text_color TEXT NOT NULL DEFAULT '#ffffff'")
    if "background_color" not in wp_cols:
        await db.execute("ALTER TABLE sector_map_waypoints ADD COLUMN background_color TEXT")
    if "show_label" not in wp_cols:
        await db.execute("ALTER TABLE sector_map_waypoints ADD COLUMN show_label INTEGER NOT NULL DEFAULT 1")


async def _m25_create_sector_maps(db: aiosqlite.Connection):
    """Create sector map tables for the hex grid map system."""
    await db.execute("""
        CREATE TABLE IF NOT EXISTS sector_maps (
            id TEXT PRIMARY KEY,
            ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            description TEXT,
            hex_size INTEGER NOT NULL DEFAULT 48,
            grid_width INTEGER NOT NULL DEFAULT 20,
            grid_height INTEGER NOT NULL DEFAULT 15,
            background_color TEXT NOT NULL DEFAULT '#08081a',
            background_image_url TEXT,
            is_active INTEGER NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
    """)
    await db.execute("""
        CREATE TABLE IF NOT EXISTS sector_sprites (
            id TEXT PRIMARY KEY,
            ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'other' CHECK(category IN ('celestial', 'station', 'ship', 'hazard', 'other')),
            image_url TEXT NOT NULL,
            default_locked INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
    """)
    await db.execute("""
        CREATE TABLE IF NOT EXISTS sector_map_objects (
            id TEXT PRIMARY KEY,
            map_id TEXT NOT NULL REFERENCES sector_maps(id) ON DELETE CASCADE,
            sprite_id TEXT REFERENCES sector_sprites(id) ON DELETE SET NULL,
            hex_q INTEGER NOT NULL,
            hex_r INTEGER NOT NULL,
            label TEXT,
            description TEXT,
            scale REAL NOT NULL DEFAULT 1.0,
            visible INTEGER NOT NULL DEFAULT 1,
            locked INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
    """)
    await db.execute("CREATE INDEX IF NOT EXISTS idx_sector_maps_ship ON sector_maps(ship_id)")
    await db.execute("CREATE INDEX IF NOT EXISTS idx_sector_maps_active ON sector_maps(ship_id, is_active)")
    await db.execute("CREATE INDEX IF NOT EXISTS idx_sector_sprites_ship ON sector_sprites(ship_id)")
    await db.execute("CREATE INDEX IF NOT EXISTS idx_sector_map_objects_map ON sector_map_objects(map_id)")


async def _m33_assets_cooldown_until(db: aiosqlite.Connection):
    """Add cooldown_until column to track persistent cooldown state."""
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(assets)")]
    if "cooldown_until" not in cols:
        await db.execute("ALTER TABLE assets ADD COLUMN cooldown_until TEXT")


async def _m34_create_timers(db: aiosqlite.Connection):
    """Create timers table for countdown displays."""
    await db.execute("""
        CREATE TABLE IF NOT EXISTS timers (
            id TEXT PRIMARY KEY,
            ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
            label TEXT NOT NULL,
            end_time TEXT NOT NULL,
            severity TEXT NOT NULL DEFAULT 'warning' CHECK(severity IN ('info', 'warning', 'critical')),
            scenario_id TEXT REFERENCES scenarios(id) ON DELETE SET NULL,
            visible INTEGER NOT NULL DEFAULT 1,
            paused_at TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
    """)
    await db.execute("CREATE INDEX IF NOT EXISTS idx_timers_ship ON timers(ship_id)")
    await db.execute("CREATE INDEX IF NOT EXISTS idx_timers_end_time ON timers(end_time)")


# ---------------------------------------------------------------------------
# Versioned migrations (v35+)
#
# These run on every database after it is stamped at LEGACY_VERSION, including
# fresh ones, so they must be idempotent against the current SCHEMA. Note that
# SCHEMA itself is executed on existing databases before migrations run, so
# its CREATE INDEX statements must only reference columns that existed at
# LEGACY_VERSION (indexes on newer columns belong in the migration).
# ---------------------------------------------------------------------------


async def _m35_system_states_status_thresholds(db: aiosqlite.Connection):
    """Add status_thresholds column for custom value→status mappings."""
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(system_states)")]
    if "status_thresholds" not in cols:
        await db.execute("ALTER TABLE system_states ADD COLUMN status_thresholds TEXT DEFAULT NULL")


async def _m36_posture_state_hail_active(db: aiosqlite.Connection):
    """Add hail_active column to posture_state for transmission hail notifications."""
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(posture_state)")]
    if "hail_active" not in cols:
        await db.execute("ALTER TABLE posture_state ADD COLUMN hail_active INTEGER NOT NULL DEFAULT 0")


async def _m37_migrate_constellation_to_uuid(db: aiosqlite.Connection):
    """Convert 'constellation' ship ID to UUID, updating all references."""
    # Check if migration is needed
    cursor = await db.execute("SELECT id FROM ships WHERE id = 'constellation'")
    if not await cursor.fetchone():
        return  # Already migrated or doesn't exist

    new_uuid = str(uuid.uuid4())
    old_prefix = "constellation_"
    new_prefix = f"{new_uuid}_"

    print(f"[m37] Migrating ship ID 'constellation' -> '{new_uuid}'")

    # Tables with ship_id as a regular foreign key column
    fk_tables = [
        "panels", "system_states", "events", "scenarios", "incidents",
        "tasks", "datasets", "contacts", "crew", "sensor_contacts",
        "holomap_layers", "timeline_bookmarks", "task_spawn_rules",
        "assets", "cargo", "cargo_bays", "cargo_categories",
        "sector_maps", "sector_sprites", "gm_waypoint_presets", "timers"
    ]

    # Tables with prefixed entity IDs that need updating
    prefixed_tables = [
        "panels", "system_states", "scenarios", "contacts", "crew",
        "assets", "cargo", "cargo_bays", "cargo_categories",
        "holomap_layers", "holomap_markers", "timeline_bookmarks",
        "sector_maps", "sector_sprites", "gm_waypoint_presets"
    ]

    # 1. Update the ships table primary key
    await db.execute("UPDATE ships SET id = ? WHERE id = 'constellation'", (new_uuid,))

    # 2. Update posture_state (ship_id is PRIMARY KEY)
    await db.execute("""
        INSERT INTO posture_state (ship_id, posture, posture_set_at, posture_set_by, roe, hail_active, updated_at)
        SELECT ?, posture, posture_set_at, posture_set_by, roe, hail_active, updated_at
        FROM posture_state WHERE ship_id = 'constellation'
    """, (new_uuid,))
    await db.execute("DELETE FROM posture_state WHERE ship_id = 'constellation'")

    # 3. Update glitch_state (ship_id is PRIMARY KEY)
    cursor = await db.execute("SELECT * FROM glitch_state WHERE ship_id = 'constellation'")
    if await cursor.fetchone():
        await db.execute("""
            INSERT INTO glitch_state (ship_id, intensity, panel_overrides, updated_at)
            SELECT ?, intensity, panel_overrides, updated_at
            FROM glitch_state WHERE ship_id = 'constellation'
        """, (new_uuid,))
        await db.execute("DELETE FROM glitch_state WHERE ship_id = 'constellation'")

    # 4. Update ship_id foreign keys in all tables
    for table in fk_tables:
        await db.execute(
            f"UPDATE {table} SET ship_id = ? WHERE ship_id = 'constellation'",
            (new_uuid,)
        )

    # 5. Update prefixed entity IDs
    for table in prefixed_tables:
        await db.execute(f"""
            UPDATE {table}
            SET id = REPLACE(id, ?, ?)
            WHERE id LIKE 'constellation_%'
        """, (old_prefix, new_prefix))

    # 6. Update widget_instances panel_id references
    await db.execute("""
        UPDATE widget_instances
        SET panel_id = REPLACE(panel_id, ?, ?)
        WHERE panel_id LIKE 'constellation_%'
    """, (old_prefix, new_prefix))

    # 7. Update widget_instances bindings that reference entity IDs
    await db.execute("""
        UPDATE widget_instances
        SET bindings = REPLACE(bindings, ?, ?)
        WHERE bindings LIKE '%constellation_%'
    """, (old_prefix, new_prefix))

    # 8. Update widget_instances config that might have ship name references
    # (Title widgets with hardcoded ship names - these become placeholders)
    await db.execute("""
        UPDATE widget_instances
        SET config = REPLACE(config, 'ISV Constellation', '{{ship_name}}')
        WHERE config LIKE '%ISV Constellation%'
    """)

    # 9. Update scenario actions that reference system state IDs
    await db.execute("""
        UPDATE scenarios
        SET actions = REPLACE(actions, ?, ?)
        WHERE actions LIKE '%constellation_%'
    """, (old_prefix, new_prefix))

    # 10. Update holomap markers layer_id references
    await db.execute("""
        UPDATE holomap_markers
        SET layer_id = REPLACE(layer_id, ?, ?)
        WHERE layer_id LIKE 'constellation_%'
    """, (old_prefix, new_prefix))

    # 11. Update cargo placements (cargo_id and bay_id)
    await db.execute("""
        UPDATE cargo_placements
        SET id = REPLACE(id, ?, ?),
            cargo_id = REPLACE(cargo_id, ?, ?),
            bay_id = REPLACE(bay_id, ?, ?)
        WHERE id LIKE 'constellation_%'
            OR cargo_id LIKE 'constellation_%'
            OR bay_id LIKE 'constellation_%'
    """, (old_prefix, new_prefix, old_prefix, new_prefix, old_prefix, new_prefix))

    # 12. Update cargo category_id references
    await db.execute("""
        UPDATE cargo
        SET category_id = REPLACE(category_id, ?, ?)
        WHERE category_id LIKE 'constellation_%'
    """, (old_prefix, new_prefix))

    # 13. Update sector_map_objects (map_id, sprite_id)
    await db.execute("""
        UPDATE sector_map_objects
        SET map_id = REPLACE(map_id, ?, ?),
            sprite_id = REPLACE(sprite_id, ?, ?)
        WHERE map_id LIKE 'constellation_%'
            OR sprite_id LIKE 'constellation_%'
    """, (old_prefix, new_prefix, old_prefix, new_prefix))

    # 14. Update sector_map_waypoints (map_id)
    await db.execute("""
        UPDATE sector_map_waypoints
        SET map_id = REPLACE(map_id, ?, ?)
        WHERE map_id LIKE 'constellation_%'
    """, (old_prefix, new_prefix))

    # 15. Update timers (scenario_id)
    await db.execute("""
        UPDATE timers
        SET scenario_id = REPLACE(scenario_id, ?, ?)
        WHERE scenario_id LIKE 'constellation_%'
    """, (old_prefix, new_prefix))

    # 16. Update incidents (linked_system_ids JSON array)
    await db.execute("""
        UPDATE incidents
        SET linked_system_ids = REPLACE(linked_system_ids, ?, ?)
        WHERE linked_system_ids LIKE '%constellation_%'
    """, (old_prefix, new_prefix))

    # 17. Update tasks (incident_id)
    await db.execute("""
        UPDATE tasks
        SET incident_id = REPLACE(incident_id, ?, ?)
        WHERE incident_id LIKE 'constellation_%'
    """, (old_prefix, new_prefix))

    # 18. Update assets depends_on (JSON array)
    await db.execute("""
        UPDATE assets
        SET depends_on = REPLACE(depends_on, ?, ?)
        WHERE depends_on LIKE '%constellation_%'
    """, (old_prefix, new_prefix))

    # 19. Update system_states depends_on (JSON array)
    await db.execute("""
        UPDATE system_states
        SET depends_on = REPLACE(depends_on, ?, ?)
        WHERE depends_on LIKE '%constellation_%'
    """, (old_prefix, new_prefix))

    print(f"[m37] Migration complete: updated all 'constellation' references to '{new_uuid}'")


async def _m38_crew_user_and_default_panel(db: aiosqlite.Connection):
    """Add user_id (FK to users) and default_panel_id (FK to panels) to crew table."""
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(crew)")]

    if "user_id" not in cols:
        await db.execute("ALTER TABLE crew ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE SET NULL")

    if "default_panel_id" not in cols:
        await db.execute("ALTER TABLE crew ADD COLUMN default_panel_id TEXT REFERENCES panels(id) ON DELETE SET NULL")

    # Create index for efficient lookup by user
    await db.execute("CREATE INDEX IF NOT EXISTS idx_crew_user_ship ON crew(user_id, ship_id)")


async def _m39_timers_direction_and_display(db: aiosqlite.Connection):
    """Add direction, start_time, display_preset, and gm_only columns to timers."""
    cols = [row[1] for row in await db.execute_fetchall("PRAGMA table_info(timers)")]

    if "direction" not in cols:
        await db.execute(
            "ALTER TABLE timers ADD COLUMN direction TEXT NOT NULL DEFAULT 'countdown' "
            "CHECK(direction IN ('countdown', 'countup'))"
        )

    if "start_time" not in cols:
        await db.execute("ALTER TABLE timers ADD COLUMN start_time TEXT")

    if "display_preset" not in cols:
        await db.execute(
            "ALTER TABLE timers ADD COLUMN display_preset TEXT NOT NULL DEFAULT 'full' "
            "CHECK(display_preset IN ('full', 'time_only', 'title_only'))"
        )

    if "gm_only" not in cols:
        await db.execute("ALTER TABLE timers ADD COLUMN gm_only INTEGER NOT NULL DEFAULT 0")


async def _m40_timers_nullable_end_time(db: aiosqlite.Connection):
    """Recreate timers table to make end_time nullable for countup timers."""
    # Check if end_time has NOT NULL constraint
    cursor = await db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='timers'")
    row = await cursor.fetchone()
    if not row or not row[0]:
        return  # Table doesn't exist yet

    table_sql = row[0]
    # Only migrate if end_time is NOT NULL (original migration 34 schema)
    if "end_time TEXT NOT NULL" not in table_sql:
        return  # Already nullable or different schema

    # Create new table with nullable end_time
    # An upgrade that failed halfway in an older release left this behind
    await db.execute("DROP TABLE IF EXISTS timers_new")
    await db.execute("""
        CREATE TABLE timers_new (
            id TEXT PRIMARY KEY,
            ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
            label TEXT NOT NULL,
            direction TEXT NOT NULL DEFAULT 'countdown' CHECK(direction IN ('countdown', 'countup')),
            end_time TEXT,
            start_time TEXT,
            severity TEXT NOT NULL DEFAULT 'warning' CHECK(severity IN ('info', 'warning', 'critical')),
            scenario_id TEXT REFERENCES scenarios(id) ON DELETE SET NULL,
            visible INTEGER NOT NULL DEFAULT 1,
            display_preset TEXT NOT NULL DEFAULT 'full' CHECK(display_preset IN ('full', 'time_only', 'title_only')),
            gm_only INTEGER NOT NULL DEFAULT 0,
            paused_at TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
    """)

    # Copy data from old table
    await db.execute("""
        INSERT INTO timers_new (
            id, ship_id, label, direction, end_time, start_time, severity,
            scenario_id, visible, display_preset, gm_only, paused_at, created_at, updated_at
        )
        SELECT
            id, ship_id, label,
            COALESCE(direction, 'countdown'),
            end_time, start_time, severity, scenario_id, visible,
            COALESCE(display_preset, 'full'),
            COALESCE(gm_only, 0),
            paused_at, created_at, updated_at
        FROM timers
    """)

    # Drop old table and rename new
    await db.execute("DROP TABLE timers")
    await db.execute("ALTER TABLE timers_new RENAME TO timers")

    # Recreate indexes
    await db.execute("CREATE INDEX IF NOT EXISTS idx_timers_ship ON timers(ship_id)")
    await db.execute("CREATE INDEX IF NOT EXISTS idx_timers_end_time ON timers(end_time)")


async def _m41_timers_duration_seconds(db: aiosqlite.Connection):
    """Add duration_seconds column to timers for proper reset functionality.

    This stores the original duration so reset can restore the timer to its
    original length instead of calculating from end_time - created_at (which
    grows each time the timer is paused/resumed).
    """
    cursor = await db.execute("PRAGMA table_info(timers)")
    cols = {row[1] for row in await cursor.fetchall()}

    if "duration_seconds" not in cols:
        await db.execute("ALTER TABLE timers ADD COLUMN duration_seconds INTEGER")

        # Backfill existing countdown timers with calculated duration
        await db.execute("""
            UPDATE timers
            SET duration_seconds = CAST(
                (julianday(end_time) - julianday(created_at)) * 86400 AS INTEGER
            )
            WHERE direction = 'countdown' AND end_time IS NOT NULL AND created_at IS NOT NULL
        """)


async def _m42_create_system_categories(db: aiosqlite.Connection):
    """Create system_categories table and migrate existing category strings."""
    # Create system_categories table
    await db.execute("""
        CREATE TABLE IF NOT EXISTS system_categories (
            id TEXT PRIMARY KEY,
            ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            color TEXT NOT NULL,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            UNIQUE(ship_id, name)
        )
    """)
    await db.execute("CREATE INDEX IF NOT EXISTS idx_system_categories_ship ON system_categories(ship_id)")

    # Add category_id column to system_states if it doesn't exist
    cursor = await db.execute("PRAGMA table_info(system_states)")
    cols = {row[1] for row in await cursor.fetchall()}

    if "category_id" not in cols:
        await db.execute(
            "ALTER TABLE system_states ADD COLUMN category_id TEXT REFERENCES system_categories(id) ON DELETE SET NULL"
        )

    # Migrate existing category strings to system_categories
    cursor = await db.execute("""
        SELECT DISTINCT ship_id, category FROM system_states
        WHERE category IS NOT NULL AND category != '' AND category_id IS NULL
    """)
    rows = await cursor.fetchall()

    # Define colors for common categories
    category_colors = {
        "power": "#00ffcc",
        "propulsion": "#3fb950",
        "sensors": "#8957e5",
        "communications": "#d4a72c",
        "life_support": "#238636",
        "defense": "#f85149",
        "structure": "#6e7681",
    }

    for i, row in enumerate(rows):
        ship_id, category_name = row[0], row[1]

        # Check if category already exists
        cursor = await db.execute(
            "SELECT id FROM system_categories WHERE ship_id = ? AND name = ?",
            (ship_id, category_name),
        )
        existing = await cursor.fetchone()

        if existing:
            cat_id = existing[0]
        else:
            cat_id = str(uuid.uuid4())
            # Use predefined color if available, otherwise generate random
            color = category_colors.get(category_name.lower(), f"#{random.randint(0, 0xFFFFFF):06x}")
            await db.execute(
                """INSERT INTO system_categories (id, ship_id, name, color, sort_order, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))""",
                (cat_id, ship_id, category_name, color, i),
            )

        # Link existing systems to the category
        await db.execute(
            """UPDATE system_states SET category_id = ?
            WHERE ship_id = ? AND category = ? AND category_id IS NULL""",
            (cat_id, ship_id, category_name),
        )


# ---------------------------------------------------------------------------
# Migration registry — add new migrations here
# ---------------------------------------------------------------------------

async def _m44_rename_posture_changed_events(db: aiosqlite.Connection, ship_id: str | None = None):
    """Posture events were written as 'posture_changed' while the alert feed and
    ship log look for 'posture_change', so they never showed up there."""
    await db.execute(
        "UPDATE events SET type = 'posture_change' WHERE type = 'posture_changed' AND ship_id = COALESCE(?, ship_id)",
        (ship_id,),
    )


async def _m45_ships_theme_preset(db: aiosqlite.Connection):
    """Per-ship visual theme chosen by the GM."""
    cursor = await db.execute("PRAGMA table_info(ships)")
    cols = {row[1] for row in await cursor.fetchall()}
    if "theme_preset" not in cols:
        await db.execute("ALTER TABLE ships ADD COLUMN theme_preset TEXT NOT NULL DEFAULT 'baseline'")


async def _m46_timers_auto_trigger(db: aiosqlite.Connection):
    """Countdowns go off by themselves: a per-timer opt-out, and a mark for ones that already did."""
    cursor = await db.execute("PRAGMA table_info(timers)")
    cols = {row[1] for row in await cursor.fetchall()}
    if "auto_trigger" not in cols:
        await db.execute("ALTER TABLE timers ADD COLUMN auto_trigger INTEGER NOT NULL DEFAULT 1")
    if "fired_at" not in cols:
        await db.execute("ALTER TABLE timers ADD COLUMN fired_at TEXT")


async def _m47_free_stuck_assets(db: aiosqlite.Connection, ship_id: str | None = None):
    """
    Make assets usable again that firing, or running out of ammo, left "not ready".

    Both used to clear is_ready with nothing reliable to set it back. Assets that show
    neither sign were set by the GM and keep their setting.
    """
    await db.execute(
        """
        UPDATE assets SET is_ready = 1
        WHERE is_ready = 0 AND ship_id = COALESCE(?, ship_id) AND (
            cooldown_until IS NOT NULL
            OR (ammo_max > 0 AND ammo_current <= 0)
            OR id IN (SELECT json_extract(data, '$.asset_id') FROM events WHERE type = 'weapon_fired')
        )
        """,
        (ship_id,),
    )


async def _m48_replace_environment_summary(db: aiosqlite.Connection, ship_id: str | None = None):
    """The demo ship used a widget type that never existed; show the dependency graph instead."""
    await db.execute(
        "UPDATE widget_instances SET widget_type = 'system_dependencies' WHERE widget_type = 'environment_summary'"
        " AND panel_id IN (SELECT id FROM panels WHERE ship_id = COALESCE(?, ship_id))",
        (ship_id,),
    )


async def _m49_hide_scenario_names(db: aiosqlite.Connection, ship_id: str | None = None):
    """Scenario titles are GM information; take past ones out of the player log too."""
    await db.execute(
        "UPDATE events SET transmitted = 0 WHERE type = 'scenario_executed' AND ship_id = COALESCE(?, ship_id)",
        (ship_id,),
    )
    await db.execute(
        "UPDATE events SET data = json_set(data, '$.reason', NULL)"
        " WHERE type = 'posture_change' AND json_extract(data, '$.reason') LIKE 'Scenario: %'"
        " AND ship_id = COALESCE(?, ship_id)",
        (ship_id,),
    )


async def repair_imported_ship(db: aiosqlite.Connection, ship_id: str, schema_version: object):
    """Give a ship exported by an older app the data repairs its database would have had on upgrade."""
    exported_at = schema_version if isinstance(schema_version, int) else 0
    repairs = (
        (44, _m44_rename_posture_changed_events),
        (47, _m47_free_stuck_assets),
        (48, _m48_replace_environment_summary),
        (49, _m49_hide_scenario_names),
        (57, _m57_draw_demo_decks),
    )
    for version, repair in repairs:
        if exported_at < version:
            await repair(db, ship_id)


async def _rewrite_table(db: aiosqlite.Connection, table: str, pattern: str, replacement: str):
    """
    Change a constraint of a table, and keep its rows and indexes.

    SQLite can't alter a foreign key or a CHECK, so the table is rebuilt from its own definition.
    """
    cursor = await db.execute(
        "SELECT type, sql FROM sqlite_master WHERE tbl_name = ? AND sql IS NOT NULL", (table,)
    )
    definitions = await cursor.fetchall()
    create = next(sql for kind, sql in definitions if kind == "table")
    rebuilt = re.sub(pattern, replacement, create)
    if rebuilt == create:
        return
    rebuilt = re.sub(rf'^CREATE TABLE "?{table}"?', f"CREATE TABLE {table}_new", rebuilt)
    await db.execute(rebuilt)
    await db.execute(f"INSERT INTO {table}_new SELECT * FROM {table}")
    await db.execute(f"DROP TABLE {table}")
    await db.execute(f"ALTER TABLE {table}_new RENAME TO {table}")
    for kind, sql in definitions:
        if kind == "index":
            await db.execute(sql)


async def _m50_unlink_on_delete(db: aiosqlite.Connection):
    """Deleting a record that others link to clears the link instead of failing."""
    for table, parent in (
        ("tasks", "incidents"),
        ("sensor_contacts", "contacts"),
        ("timeline_bookmarks", "events"),
        ("cargo", "cargo_categories"),
    ):
        await _rewrite_table(
            db, table, rf"REFERENCES {parent}\(id\)(?! ON DELETE)", f"REFERENCES {parent}(id) ON DELETE SET NULL"
        )


async def _m52_create_game_sessions(db: aiosqlite.Connection):
    await db.execute("""
        CREATE TABLE IF NOT EXISTS game_sessions (
            id TEXT PRIMARY KEY,
            ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
            number INTEGER NOT NULL,
            title TEXT,
            started_at TEXT NOT NULL,
            ended_at TEXT,
            recap TEXT NOT NULL DEFAULT '',
            shared_at TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
    """)
    await db.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_game_sessions_one_open ON game_sessions(ship_id) WHERE ended_at IS NULL"
    )


async def _m53_recap_drafts(db: aiosqlite.Connection):
    await db.execute("""
        CREATE TABLE IF NOT EXISTS recap_settings (
            id INTEGER PRIMARY KEY CHECK(id = 1),
            base_url TEXT,
            model TEXT,
            api_key TEXT,
            system_prompt TEXT,
            recap_prompt TEXT,
            use_player_log INTEGER NOT NULL DEFAULT 1,
            use_gm_events INTEGER NOT NULL DEFAULT 0,
            use_crew_notes INTEGER NOT NULL DEFAULT 0,
            use_shared_notes INTEGER NOT NULL DEFAULT 0
        )
    """)
    await db.execute("""
        CREATE TABLE IF NOT EXISTS recap_requests (
            id TEXT PRIMARY KEY,
            ship_id TEXT REFERENCES ships(id) ON DELETE CASCADE,
            session_id TEXT REFERENCES game_sessions(id) ON DELETE SET NULL,
            requested_by TEXT,
            address TEXT NOT NULL,
            model TEXT NOT NULL,
            sent TEXT NOT NULL,
            received TEXT,
            error TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            finished_at TEXT
        )
    """)
    cursor = await db.execute("PRAGMA table_info(crew)")
    if "in_recap" not in {row[1] for row in await cursor.fetchall()}:
        await db.execute("ALTER TABLE crew ADD COLUMN in_recap INTEGER NOT NULL DEFAULT 1")



async def _m54_cleared_alerts(db: aiosqlite.Connection):
    cursor = await db.execute("PRAGMA table_info(events)")
    if "cleared" not in {row[1] for row in await cursor.fetchall()}:
        await db.execute("ALTER TABLE events ADD COLUMN cleared INTEGER NOT NULL DEFAULT 0")


async def _m55_session_highlights(db: aiosqlite.Connection):
    cursor = await db.execute("PRAGMA table_info(game_sessions)")
    columns = {row[1] for row in await cursor.fetchall()}
    for column in ("posture_at_start", "highlights"):
        if column not in columns:
            await db.execute(f"ALTER TABLE game_sessions ADD COLUMN {column} TEXT")


async def _m56_transmitted_at(db: aiosqlite.Connection):
    cursor = await db.execute("PRAGMA table_info(events)")
    if "transmitted_at" not in {row[1] for row in await cursor.fetchall()}:
        await db.execute("ALTER TABLE events ADD COLUMN transmitted_at TEXT")


async def _m57_draw_demo_decks(db: aiosqlite.Connection, ship_id: str | None = None):
    """
    Give the demo ship its drawn deck plans in place of the shapes the app used to generate.

    Only the four decks it came with, and only while they have no picture of the GM's own.
    A marker moves to its room on the new plan if it is still where the demo put it.
    """
    decks = ("Deck 1 - Command", "Deck 2 - Operations", "Deck 3 - Engineering", "Deck 4 - Cargo")
    moves = (
        ("Bridge", 0.5, 0.15, 0.5, 0.12),
        ("Sensor Array", 0.25, 0.35, 0.63, 0.24),
        ("Crew Quarters", 0.5, 0.6, 0.37, 0.52),
        ("Main Reactor", 0.5, 0.3, 0.5, 0.45),
        ("Unstable Cargo", 0.3, 0.5, 0.36, 0.42),
    )
    art = Path(__file__).parent / "starters" / "explorer" / "assets" / "holomap"
    for number, name in enumerate(decks, start=1):
        cursor = await db.execute(
            "SELECT id FROM holomap_layers WHERE name = ? AND image_url = 'placeholder' AND ship_id = COALESCE(?, ship_id)",
            (name, ship_id),
        )
        for (layer_id,) in await cursor.fetchall():
            filename = f"{uuid.uuid4().hex}.svg"
            folder = uploads_root() / "holomap"
            folder.mkdir(parents=True, exist_ok=True)
            (folder / filename).write_bytes((art / f"explorer-{number}.svg").read_bytes())
            await db.execute(
                "UPDATE holomap_layers SET image_url = ? WHERE id = ?", (f"/uploads/holomap/{filename}", layer_id)
            )
            for label, old_x, old_y, x, y in moves:
                await db.execute(
                    "UPDATE holomap_markers SET x = ?, y = ? WHERE layer_id = ? AND label = ? AND x = ? AND y = ?",
                    (x, y, layer_id, label, old_x, old_y),
                )


async def _m58_suspicious_radar_contacts(db: aiosqlite.Connection):
    """Every menu offers "suspicious", but the table refused it."""
    await _rewrite_table(
        db,
        "sensor_contacts",
        r"iff IN \([^)]*\)",
        "iff IN ('friendly', 'neutral', 'suspicious', 'hostile', 'unknown')",
    )


async def _m59_create_turn_order(db: aiosqlite.Connection):
    await db.execute("""
        CREATE TABLE IF NOT EXISTS turn_entries (
            id TEXT PRIMARY KEY,
            ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            side TEXT NOT NULL DEFAULT 'unknown' CHECK(side IN ('friendly', 'neutral', 'suspicious', 'hostile', 'unknown')),
            hidden INTEGER NOT NULL DEFAULT 0,
            position INTEGER NOT NULL
        )
    """)
    await db.execute("CREATE INDEX IF NOT EXISTS idx_turn_entries_ship ON turn_entries(ship_id)")
    await db.execute("""
        CREATE TABLE IF NOT EXISTS turn_order (
            ship_id TEXT PRIMARY KEY REFERENCES ships(id) ON DELETE CASCADE,
            active INTEGER NOT NULL DEFAULT 0,
            round INTEGER NOT NULL DEFAULT 1,
            current_id TEXT REFERENCES turn_entries(id) ON DELETE SET NULL
        )
    """)


MIGRATIONS: list[tuple[int, str, ...]] = [
    (1, "Add transmitted column to events", _m01_events_transmitted),
    (2, "Add depends_on to system_states", _m02_system_states_depends_on),
    (3, "Add bearing_deg to sensor_contacts", _m03_sensor_contacts_bearing_deg),
    (4, "Add range_km to sensor_contacts", _m04_sensor_contacts_range_km),
    (5, "Add visible to sensor_contacts", _m05_sensor_contacts_visible),
    (6, "Create sensor_contacts visibility index", _m06_sensor_contacts_visible_index),
    (7, "Add position to scenarios + initialize order", _m07_scenarios_position),
    (8, "Create scenarios position index", _m08_scenarios_position_index),
    (9, "Add visible to holomap_markers", _m09_holomap_markers_visible),
    (10, "Add depends_on to assets", _m10_assets_depends_on),
    (
        11,
        "Rename widget types (invisible_spacer->spacer, spacer->divider)",
        _m11_rename_widget_types,
    ),
    (
        12,
        "Migrate fully_operational to optimal status values",
        _m12_status_fully_operational_to_optimal,
    ),
    (
        13,
        "Recreate system_states table for optimal CHECK constraint",
        _m13_recreate_system_states_for_optimal,
    ),
    (14, "Recreate assets table for optimal CHECK constraint", _m14_recreate_assets_for_optimal),
    (15, "Add size_class to cargo", _m15_cargo_size_class),
    (16, "Add shape_variant to cargo", _m16_cargo_shape_variant),
    (17, "Create cargo_bays table", _m17_create_cargo_bays),
    (18, "Create cargo_placements table", _m18_create_cargo_placements),
    (19, "Add cargo category fields + migrate category strings", _m19_cargo_category_fields),
    (20, "Compose cargo quantity/unit/value/description into notes", _m20_cargo_compose_notes),
    (
        21,
        "Add ON DELETE SET NULL to holomap_markers foreign keys",
        _m21_holomap_markers_fk_on_delete,
    ),
    (22, "Add source column to events", _m22_events_source),
    (23, "Add visible column to tasks", _m23_tasks_visible),
    (24, "Add compact_type to panels", _m24_panels_compact_type),
    (25, "Create sector map tables (sector_maps, sector_sprites, sector_map_objects)", _m25_create_sector_maps),
    (26, "Add grid_visible/grid_color/grid_opacity to sector_maps", _m26_sector_maps_grid_settings),
    (
        27,
        "Recreate sector_map_objects: add visibility_state enum + rotation, drop visible bool",
        _m27_sector_map_objects_visibility_and_rotation,
    ),
    (28, "Add grid_radius and background transform fields to sector_maps", _m28_sector_maps_transforms_and_radius),
    (29, "Create sector_map_waypoints table", _m29_create_sector_map_waypoints),
    (30, "Add bg_opacity to sector_maps", _m30_sector_maps_bg_opacity),
    (31, "Create gm_waypoint_presets table", _m31_create_gm_waypoint_presets),
    (32, "Add text styling and pinning to waypoint presets", _m32_enhance_gm_waypoint_presets),
    (33, "Add cooldown_until to assets", _m33_assets_cooldown_until),
    (34, "Create timers table", _m34_create_timers),
    (35, "Add status_thresholds to system_states", _m35_system_states_status_thresholds),
    (36, "Add hail_active to posture_state", _m36_posture_state_hail_active),
    (37, "Migrate constellation ship ID to UUID", _m37_migrate_constellation_to_uuid),
    (38, "Add user_id and default_panel_id to crew", _m38_crew_user_and_default_panel),
    (39, "Add direction, start_time, display_preset, gm_only to timers", _m39_timers_direction_and_display),
    (40, "Make timers.end_time nullable for countup timers", _m40_timers_nullable_end_time),
    (41, "Add duration_seconds to timers for reset functionality", _m41_timers_duration_seconds),
    (42, "Create system_categories table and migrate category strings", _m42_create_system_categories),
    # v30 added bg_opacity but SCHEMA never did, so databases created fresh
    # (including the Docker template) lack it. Same idempotent ALTER as v30.
    (43, "Add bg_opacity to sector_maps where the fresh schema missed it", _m30_sector_maps_bg_opacity),
    (44, "Rename posture_changed events to posture_change", _m44_rename_posture_changed_events),
    (45, "Add theme_preset to ships", _m45_ships_theme_preset),
    (46, "Add auto_trigger and fired_at to timers", _m46_timers_auto_trigger),
    (47, "Make assets stuck after firing ready again", _m47_free_stuck_assets),
    (48, "Replace the environment_summary widget that never existed", _m48_replace_environment_summary),
    (49, "Hide scenario names from players", _m49_hide_scenario_names),
    (50, "Clear links to a deleted record instead of refusing the delete", _m50_unlink_on_delete),
    (51, "Remove deleted systems from dependency lists", drop_dead_dependencies),
    (52, "Create game_sessions table", _m52_create_game_sessions),
    (53, "Create recap_settings and recap_requests, add in_recap to crew", _m53_recap_drafts),
    (54, "Add cleared to events", _m54_cleared_alerts),
    (55, "Add highlights to game_sessions", _m55_session_highlights),
    (56, "Add transmitted_at to events", _m56_transmitted_at),
    (57, "Draw the demo ship's deck plans", _m57_draw_demo_decks),
    (58, "Allow suspicious radar contacts", _m58_suspicious_radar_contacts),
    (59, "Create turn_entries and turn_order tables", _m59_create_turn_order),
]
