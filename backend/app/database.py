"""
Database connection and initialization.
"""

from pathlib import Path

import aiosqlite

from app.config import settings

# Extract the file path from the database URL
DB_PATH = settings.database_url.replace("sqlite+aiosqlite:///", "")


async def configure_connection(db: aiosqlite.Connection) -> None:
    """Apply per-connection pragmas (foreign_keys is off by default in SQLite)."""
    db.row_factory = aiosqlite.Row
    await db.execute("PRAGMA foreign_keys = ON")
    await db.execute("PRAGMA busy_timeout = 5000")


async def get_db():
    """Get database connection as async context manager."""
    db = await aiosqlite.connect(DB_PATH)
    await configure_connection(db)
    try:
        yield db
    finally:
        await db.close()


async def init_db():
    """Initialize database schema and apply pending migrations."""
    from app.migrations import apply_migrations, backup_before_upgrade

    Path(DB_PATH).parent.mkdir(parents=True, exist_ok=True)

    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute("PRAGMA foreign_keys = ON")
        # WAL is persistent per database file; lets players read while the GM writes
        await db.execute("PRAGMA journal_mode = WAL")

        await backup_before_upgrade(db, Path(DB_PATH))

        # Create tables (IF NOT EXISTS is safe for existing DBs)
        await db.executescript(SCHEMA)
        await db.commit()

        # Apply versioned migrations
        await apply_migrations(db)


SCHEMA = """
-- Ships table
CREATE TABLE IF NOT EXISTS ships (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    ship_class TEXT,
    registry TEXT,
    description TEXT,
    attributes TEXT NOT NULL DEFAULT '{}',
    theme_preset TEXT NOT NULL DEFAULT 'baseline',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Panels table
CREATE TABLE IF NOT EXISTS panels (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    slug TEXT NOT NULL,
    station_group TEXT NOT NULL CHECK(station_group IN ('command', 'engineering', 'sensors', 'tactical', 'life_support', 'communications', 'operations', 'admin')),
    role_visibility TEXT NOT NULL DEFAULT '["player", "gm"]',
    sort_order INTEGER NOT NULL DEFAULT 0,
    icon_id TEXT,
    description TEXT,
    grid_columns INTEGER NOT NULL DEFAULT 24,
    grid_rows INTEGER NOT NULL DEFAULT 8,
    compact_type TEXT NOT NULL DEFAULT 'vertical' CHECK(compact_type IN ('vertical', 'none')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(ship_id, slug)
);

-- System states table
CREATE TABLE IF NOT EXISTS system_states (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'operational' CHECK(status IN ('optimal', 'operational', 'degraded', 'compromised', 'critical', 'destroyed', 'offline')),
    value REAL NOT NULL DEFAULT 100,
    max_value REAL NOT NULL DEFAULT 100,
    unit TEXT DEFAULT '%',
    category TEXT,
    category_id TEXT REFERENCES system_categories(id) ON DELETE SET NULL,
    depends_on TEXT NOT NULL DEFAULT '[]',
    status_thresholds TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Widget instances table
CREATE TABLE IF NOT EXISTS widget_instances (
    id TEXT PRIMARY KEY,
    panel_id TEXT NOT NULL REFERENCES panels(id) ON DELETE CASCADE,
    widget_type TEXT NOT NULL,
    x INTEGER NOT NULL DEFAULT 0,
    y INTEGER NOT NULL DEFAULT 0,
    width INTEGER NOT NULL DEFAULT 2,
    height INTEGER NOT NULL DEFAULT 1,
    config TEXT NOT NULL DEFAULT '{}',
    bindings TEXT NOT NULL DEFAULT '{}',
    label TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Events table
CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'info' CHECK(severity IN ('info', 'warning', 'critical')),
    message TEXT NOT NULL,
    data TEXT DEFAULT '{}',
    transmitted INTEGER NOT NULL DEFAULT 1,
    source TEXT NOT NULL DEFAULT 'system',
    cleared INTEGER NOT NULL DEFAULT 0, -- off the alert feed, kept for the recap of its session
    -- Since when players could read an entry that was revealed later than it was written, or that they
    -- cleared from their console since. Empty for all others, and when the GM takes an entry back
    transmitted_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Evenings of play. Players see one only after the GM shares its recap (shared_at)
CREATE TABLE IF NOT EXISTS game_sessions (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    title TEXT,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    recap TEXT NOT NULL DEFAULT '',
    shared_at TEXT,
    posture_at_start TEXT, -- the log may not reach back to when it was set
    highlights TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- One open session per ship, also when Start is clicked twice
CREATE UNIQUE INDEX IF NOT EXISTS idx_game_sessions_one_open ON game_sessions(ship_id) WHERE ended_at IS NULL;

-- The language model that may draft recaps, one row for the whole app. A NULL prompt is the default
-- one, so improved defaults reach everyone who never changed them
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
);
INSERT OR IGNORE INTO recap_settings (id) VALUES (1);

-- What was sent to that model and what came back. A connection test has no ship. The texts are the
-- ship's own story, so they go when the ship is deleted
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
);

-- Scenarios table
CREATE TABLE IF NOT EXISTS scenarios (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    actions TEXT NOT NULL DEFAULT '[]',
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Scenario runs table: what the last runs changed, so the GM can undo them.
-- Not exported with a ship: it describes one evening, not the ship
CREATE TABLE IF NOT EXISTS scenario_runs (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    scenario_name TEXT NOT NULL,
    changes TEXT NOT NULL,
    event_ids TEXT NOT NULL,
    sounds TEXT NOT NULL,
    created_at TEXT NOT NULL
);

-- Posture state table
CREATE TABLE IF NOT EXISTS posture_state (
    ship_id TEXT PRIMARY KEY REFERENCES ships(id) ON DELETE CASCADE,
    posture TEXT NOT NULL DEFAULT 'green' CHECK(posture IN ('green', 'yellow', 'red', 'silent_running', 'general_quarters')),
    posture_set_at TEXT NOT NULL DEFAULT (datetime('now')),
    posture_set_by TEXT NOT NULL DEFAULT 'gm',
    roe TEXT NOT NULL DEFAULT '{"weapons_safeties":"on","comms_broadcast":"open","transponder":"active","sensor_emissions":"standard"}',
    hail_active INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Incidents table
CREATE TABLE IF NOT EXISTS incidents (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    severity TEXT NOT NULL CHECK(severity IN ('minor', 'moderate', 'major', 'critical')),
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'contained', 'resolved', 'failed')),
    linked_system_ids TEXT NOT NULL DEFAULT '[]',
    effects TEXT NOT NULL DEFAULT '[]',
    source TEXT NOT NULL DEFAULT 'manual',
    source_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    resolved_at TEXT
);

-- Tasks table
CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    incident_id TEXT REFERENCES incidents(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    description TEXT,
    station TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'active', 'succeeded', 'failed', 'expired')),
    time_limit INTEGER,
    expires_at TEXT,
    on_success TEXT NOT NULL DEFAULT '[]',
    on_failure TEXT NOT NULL DEFAULT '[]',
    on_expire TEXT NOT NULL DEFAULT '[]',
    claimed_by TEXT,
    visible INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    started_at TEXT,
    completed_at TEXT
);

-- Glitch state table
CREATE TABLE IF NOT EXISTS glitch_state (
    ship_id TEXT PRIMARY KEY REFERENCES ships(id) ON DELETE CASCADE,
    intensity REAL NOT NULL DEFAULT 0,
    panel_overrides TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Datasets table
CREATE TABLE IF NOT EXISTS datasets (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    schema TEXT NOT NULL DEFAULT '{}',
    data TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Contacts table (NPC dossiers)
CREATE TABLE IF NOT EXISTS contacts (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    affiliation TEXT,
    threat_level TEXT CHECK(threat_level IN ('friendly', 'neutral', 'suspicious', 'hostile', 'unknown')),
    role TEXT,
    notes TEXT,
    image_url TEXT,
    tags TEXT NOT NULL DEFAULT '[]',
    last_contacted_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Crew members table
CREATE TABLE IF NOT EXISTS crew (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    role TEXT,
    status TEXT NOT NULL DEFAULT 'fit_for_duty' CHECK(status IN ('fit_for_duty', 'light_duty', 'incapacitated', 'critical', 'deceased', 'on_leave', 'missing')),
    player_name TEXT,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    default_panel_id TEXT REFERENCES panels(id) ON DELETE SET NULL,
    is_npc INTEGER NOT NULL DEFAULT 1,
    notes TEXT,
    in_recap INTEGER NOT NULL DEFAULT 1,
    condition_tags TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Sensor contacts table (detected vessels/objects)
CREATE TABLE IF NOT EXISTS sensor_contacts (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
    confidence INTEGER NOT NULL DEFAULT 50 CHECK(confidence >= 0 AND confidence <= 100),
    iff TEXT NOT NULL DEFAULT 'unknown' CHECK(iff IN ('friendly', 'neutral', 'suspicious', 'hostile', 'unknown')),
    threat TEXT NOT NULL DEFAULT 'unknown' CHECK(threat IN ('none', 'low', 'moderate', 'high', 'critical', 'unknown')),
    range TEXT,
    bearing TEXT,
    vector TEXT,
    signal_strength INTEGER,
    bearing_deg REAL,
    range_km REAL,
    visible INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    first_detected_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    lost_contact_at TEXT
);

-- Holomap layers table
CREATE TABLE IF NOT EXISTS holomap_layers (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    image_url TEXT NOT NULL,
    deck_level TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    visible INTEGER NOT NULL DEFAULT 1,
    image_scale REAL NOT NULL DEFAULT 1.0,
    image_offset_x REAL NOT NULL DEFAULT 0.0,
    image_offset_y REAL NOT NULL DEFAULT 0.0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Holomap markers table
CREATE TABLE IF NOT EXISTS holomap_markers (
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
);

-- Timeline bookmarks table
CREATE TABLE IF NOT EXISTS timeline_bookmarks (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
    label TEXT NOT NULL,
    description TEXT,
    bookmark_type TEXT NOT NULL DEFAULT 'manual' CHECK(bookmark_type IN ('manual', 'auto', 'milestone')),
    created_by TEXT NOT NULL DEFAULT 'gm',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Task spawn rules table
CREATE TABLE IF NOT EXISTS task_spawn_rules (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    trigger TEXT NOT NULL,
    task_template TEXT NOT NULL,
    cooldown INTEGER,
    last_triggered_at TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Assets table (weapons, drones, probes)
CREATE TABLE IF NOT EXISTS assets (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    asset_type TEXT NOT NULL CHECK(asset_type IN ('energy_weapon', 'torpedo', 'missile', 'railgun', 'laser', 'particle_beam', 'drone', 'probe')),
    status TEXT NOT NULL DEFAULT 'operational' CHECK(status IN ('optimal', 'operational', 'degraded', 'compromised', 'critical', 'destroyed', 'offline')),

    -- Ammo/Resources
    ammo_current INTEGER NOT NULL DEFAULT 0,
    ammo_max INTEGER NOT NULL DEFAULT 0,
    ammo_type TEXT,

    -- Combat Stats
    range REAL NOT NULL DEFAULT 0,
    range_unit TEXT NOT NULL DEFAULT 'km',
    damage REAL,
    accuracy REAL,

    -- Timing
    charge_time REAL,
    cooldown REAL,

    -- Weapon Mode
    fire_mode TEXT CHECK(fire_mode IN ('single', 'burst', 'sustained', 'auto')),

    -- State
    is_armed INTEGER NOT NULL DEFAULT 0,
    is_ready INTEGER NOT NULL DEFAULT 1,
    current_target TEXT,
    cooldown_until TEXT,

    -- Mount/Location
    mount_location TEXT CHECK(mount_location IN ('port', 'starboard', 'dorsal', 'ventral', 'fore', 'aft')),

    -- Dependencies (JSON array of system state IDs)
    depends_on TEXT NOT NULL DEFAULT '[]',

    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Cargo inventory table
CREATE TABLE IF NOT EXISTS cargo (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    category TEXT,
    quantity REAL NOT NULL DEFAULT 0,
    unit TEXT NOT NULL DEFAULT 'units',
    description TEXT,
    value REAL,
    location TEXT,
    size_class TEXT NOT NULL DEFAULT 'small' CHECK(size_class IN ('tiny', 'x_small', 'small', 'medium', 'large', 'x_large', 'huge')),
    shape_variant INTEGER NOT NULL DEFAULT 0,
    category_id TEXT REFERENCES cargo_categories(id) ON DELETE SET NULL,
    notes TEXT,
    color TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Cargo bays table (polyomino grid containers)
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
);

-- Cargo placements table (cargo positions in bays)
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
);

-- Cargo categories table
CREATE TABLE IF NOT EXISTS cargo_categories (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(ship_id, name)
);

-- System categories table
CREATE TABLE IF NOT EXISTS system_categories (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(ship_id, name)
);
CREATE INDEX IF NOT EXISTS idx_system_categories_ship ON system_categories(ship_id);

-- Sector maps table
CREATE TABLE IF NOT EXISTS sector_maps (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    hex_size INTEGER NOT NULL DEFAULT 12,
    grid_width INTEGER NOT NULL DEFAULT 60,
    grid_height INTEGER NOT NULL DEFAULT 40,
    grid_radius INTEGER NOT NULL DEFAULT 25,
    background_color TEXT NOT NULL DEFAULT '#08081a',
    background_image_url TEXT,
    bg_scale REAL NOT NULL DEFAULT 1.0,
    bg_rotation REAL NOT NULL DEFAULT 0,
    bg_offset_x REAL NOT NULL DEFAULT 0,
    bg_offset_y REAL NOT NULL DEFAULT 0,
    bg_opacity REAL NOT NULL DEFAULT 1.0,
    grid_visible INTEGER NOT NULL DEFAULT 1,
    grid_color TEXT NOT NULL DEFAULT 'cyan',
    grid_opacity REAL NOT NULL DEFAULT 0.15,
    is_active INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Sector sprites table (sprite library)
CREATE TABLE IF NOT EXISTS sector_sprites (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'other' CHECK(category IN ('celestial', 'station', 'ship', 'hazard', 'other')),
    image_url TEXT NOT NULL,
    default_locked INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Sector map objects table (placed instances)
CREATE TABLE IF NOT EXISTS sector_map_objects (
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
);

-- Sector map waypoints table (temporary GM/player markers)
CREATE TABLE IF NOT EXISTS sector_map_waypoints (
    id TEXT PRIMARY KEY,
    map_id TEXT NOT NULL REFERENCES sector_maps(id) ON DELETE CASCADE,
    hex_q INTEGER NOT NULL,
    hex_r INTEGER NOT NULL,
    label TEXT,
    color TEXT NOT NULL DEFAULT '#ff6b6b',
    symbol TEXT NOT NULL DEFAULT '◆',
    text_color TEXT NOT NULL DEFAULT '#ffffff',
    background_color TEXT,
    show_label INTEGER NOT NULL DEFAULT 1,
    created_by TEXT NOT NULL DEFAULT 'gm'
        CHECK(created_by IN ('gm', 'player')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- GM waypoint presets table (customizable quick waypoint slots)
CREATE TABLE IF NOT EXISTS gm_waypoint_presets (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    name TEXT,
    color TEXT NOT NULL DEFAULT '#ff6b6b',
    symbol TEXT NOT NULL DEFAULT '◆',
    is_pinned INTEGER NOT NULL DEFAULT 1,
    pin_order INTEGER,
    text_color TEXT NOT NULL DEFAULT '#ffffff',
    background_color TEXT,
    show_label INTEGER NOT NULL DEFAULT 1,
    slot_index INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(ship_id, pin_order)
);

-- Timers table (countdown/countup displays)
CREATE TABLE IF NOT EXISTS timers (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    direction TEXT NOT NULL DEFAULT 'countdown' CHECK(direction IN ('countdown', 'countup')),
    end_time TEXT,
    start_time TEXT,
    duration_seconds INTEGER,  -- Original duration for reset (countdown only)
    severity TEXT NOT NULL DEFAULT 'warning' CHECK(severity IN ('info', 'warning', 'critical')),
    scenario_id TEXT REFERENCES scenarios(id) ON DELETE SET NULL,
    visible INTEGER NOT NULL DEFAULT 1,
    display_preset TEXT NOT NULL DEFAULT 'full' CHECK(display_preset IN ('full', 'time_only', 'title_only')),
    gm_only INTEGER NOT NULL DEFAULT 0,
    auto_trigger INTEGER NOT NULL DEFAULT 1,  -- 0: scenario waits for the GM at zero
    paused_at TEXT,
    fired_at TEXT,  -- set once the countdown has gone off; cleared by a reset
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_timers_ship ON timers(ship_id);
CREATE INDEX IF NOT EXISTS idx_timers_end_time ON timers(end_time);

-- Turn order: who acts when
CREATE TABLE IF NOT EXISTS turn_entries (
    id TEXT PRIMARY KEY,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    side TEXT NOT NULL DEFAULT 'unknown' CHECK(side IN ('friendly', 'neutral', 'suspicious', 'hostile', 'unknown')),
    hidden INTEGER NOT NULL DEFAULT 0,
    position INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_turn_entries_ship ON turn_entries(ship_id);

-- Turn order: whether turn mode is on, and whose turn it is. No row means it was never used
CREATE TABLE IF NOT EXISTS turn_order (
    ship_id TEXT PRIMARY KEY REFERENCES ships(id) ON DELETE CASCADE,
    active INTEGER NOT NULL DEFAULT 0,
    round INTEGER NOT NULL DEFAULT 1,
    current_id TEXT REFERENCES turn_entries(id) ON DELETE SET NULL
);

-- Users table (authentication)
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'player' CHECK(role IN ('admin', 'gm', 'player')),
    is_active INTEGER NOT NULL DEFAULT 1,
    must_change_password INTEGER NOT NULL DEFAULT 0,
    last_login_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- User-ship access (many-to-many with per-ship role override)
CREATE TABLE IF NOT EXISTS ship_access (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
    role_override TEXT CHECK(role_override IN ('gm', 'player')),
    can_edit INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, ship_id)
);

-- Sessions table (auth sessions)
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_activity_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_panels_ship ON panels(ship_id);
CREATE INDEX IF NOT EXISTS idx_system_states_ship ON system_states(ship_id);
CREATE INDEX IF NOT EXISTS idx_widget_instances_panel ON widget_instances(panel_id);
CREATE INDEX IF NOT EXISTS idx_events_ship ON events(ship_id);
CREATE INDEX IF NOT EXISTS idx_events_created ON events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_source ON events(source);
CREATE INDEX IF NOT EXISTS idx_scenarios_ship ON scenarios(ship_id);
CREATE INDEX IF NOT EXISTS idx_scenarios_position ON scenarios(ship_id, position);
CREATE INDEX IF NOT EXISTS idx_incidents_ship_status ON incidents(ship_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_ship_station ON tasks(ship_id, station);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_contacts_ship ON contacts(ship_id);
CREATE INDEX IF NOT EXISTS idx_sensor_contacts_ship ON sensor_contacts(ship_id);
CREATE INDEX IF NOT EXISTS idx_sensor_contacts_iff ON sensor_contacts(iff);
CREATE INDEX IF NOT EXISTS idx_sensor_contacts_visible ON sensor_contacts(visible);
CREATE INDEX IF NOT EXISTS idx_holomap_layers_ship ON holomap_layers(ship_id);
CREATE INDEX IF NOT EXISTS idx_holomap_markers_layer ON holomap_markers(layer_id);
CREATE INDEX IF NOT EXISTS idx_timeline_bookmarks_ship ON timeline_bookmarks(ship_id);
CREATE INDEX IF NOT EXISTS idx_task_spawn_rules_ship ON task_spawn_rules(ship_id);
CREATE INDEX IF NOT EXISTS idx_assets_ship ON assets(ship_id);
CREATE INDEX IF NOT EXISTS idx_assets_type ON assets(asset_type);
CREATE INDEX IF NOT EXISTS idx_cargo_ship ON cargo(ship_id);
CREATE INDEX IF NOT EXISTS idx_cargo_category ON cargo(category);
CREATE INDEX IF NOT EXISTS idx_cargo_bays_ship ON cargo_bays(ship_id);
CREATE INDEX IF NOT EXISTS idx_cargo_placements_bay ON cargo_placements(bay_id);
CREATE INDEX IF NOT EXISTS idx_cargo_placements_cargo ON cargo_placements(cargo_id);
CREATE INDEX IF NOT EXISTS idx_crew_ship ON crew(ship_id);
CREATE INDEX IF NOT EXISTS idx_crew_status ON crew(status);
-- idx_crew_user_ship created by migration 38 (user_id column may not exist yet)
CREATE INDEX IF NOT EXISTS idx_cargo_categories_ship ON cargo_categories(ship_id);
CREATE INDEX IF NOT EXISTS idx_sector_maps_ship ON sector_maps(ship_id);
CREATE INDEX IF NOT EXISTS idx_sector_maps_active ON sector_maps(ship_id, is_active);
CREATE INDEX IF NOT EXISTS idx_sector_sprites_ship ON sector_sprites(ship_id);
CREATE INDEX IF NOT EXISTS idx_sector_map_objects_map ON sector_map_objects(map_id);
CREATE INDEX IF NOT EXISTS idx_sector_waypoints_map ON sector_map_waypoints(map_id);
CREATE INDEX IF NOT EXISTS idx_gm_waypoint_presets_ship ON gm_waypoint_presets(ship_id);
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_ship_access_user ON ship_access(user_id);
CREATE INDEX IF NOT EXISTS idx_ship_access_ship ON ship_access(ship_id);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
"""
