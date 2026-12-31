"""
Migration parity: an upgraded legacy database must end up with the same
schema as a database created fresh from SCHEMA.

Databases that predate version tracking are stamped at LEGACY_VERSION (v34)
and then receive migrations v35+. The legacy state is reconstructed from
SCHEMA by undoing exactly what those later migrations add.
"""

import json
import re
from pathlib import Path

import aiosqlite
import pytest

from app import database, migrations
from app.database import SCHEMA
from app.migrations import LEGACY_VERSION, MIGRATIONS, apply_migrations

# What migrations after LEGACY_VERSION add, per table (columns to strip).
POST_LEGACY_COLUMNS = {
    "system_states": ["status_thresholds", "category_id"],  # v35, v42
    "posture_state": ["hail_active"],  # v36
    "crew": ["user_id", "default_panel_id"],  # v38
}
# Tables created after LEGACY_VERSION (v42)
POST_LEGACY_TABLES = ["system_categories"]

# timers as created by v34, before v39-v41 reshaped it
V34_TIMERS = """CREATE TABLE IF NOT EXISTS timers (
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
)"""

_CREATE_TABLE_RE = re.compile(r"CREATE TABLE IF NOT EXISTS (\w+) \((.*?)\n\)", re.S)


def legacy_v34_schema() -> str:
    """SCHEMA as it looked at LEGACY_VERSION (before migrations v35+)."""

    def rewrite(match: re.Match) -> str:
        table, body = match.group(1), match.group(2)
        if table == "timers":
            return V34_TIMERS
        if table in POST_LEGACY_TABLES:
            return "SELECT 1"
        drop = POST_LEGACY_COLUMNS.get(table, [])
        lines = [ln for ln in body.split("\n") if not any(ln.strip().startswith(f"{c} ") for c in drop)]
        return f"CREATE TABLE IF NOT EXISTS {table} ({chr(10).join(lines)}\n)"

    schema = _CREATE_TABLE_RE.sub(rewrite, SCHEMA)
    # Indexes on things that don't exist yet at v34
    kept = []
    for stmt in schema.split(";"):
        if re.search(r"CREATE INDEX .* ON (system_categories)\b", stmt):
            continue
        kept.append(stmt)
    return ";".join(kept)


async def describe(db: aiosqlite.Connection) -> dict:
    """Tables -> columns/foreign keys, plus index names (excluding internals)."""
    rows = await db.execute_fetchall(
        "SELECT type, name, tbl_name FROM sqlite_master "
        "WHERE name NOT LIKE 'sqlite_%' AND name != '_schema_version'"
    )
    tables = sorted(name for typ, name, _ in rows if typ == "table")
    result = {"indexes": sorted((name, tbl) for typ, name, tbl in rows if typ == "index")}
    for table in tables:
        cols = await db.execute_fetchall(f"PRAGMA table_info({table})")
        fks = await db.execute_fetchall(f"PRAGMA foreign_key_list({table})")
        result[table] = {
            # (name, type, notnull, default, pk); column order is irrelevant
            "columns": sorted((c[1], c[2], c[3], c[4], c[5]) for c in cols),
            "fks": sorted((f[2], f[3], f[4], f[5], f[6]) for f in fks),
        }
    return result


async def _fresh_db(path) -> dict:
    async with aiosqlite.connect(path) as db:
        await db.executescript(SCHEMA)
        await db.commit()
        await apply_migrations(db)
        return await describe(db)


async def _upgraded_legacy_db(path) -> dict:
    async with aiosqlite.connect(path) as db:
        await db.executescript(legacy_v34_schema())
        await db.commit()
        # Same sequence as init_db() on an existing pre-versioning database
        await db.executescript(SCHEMA)
        await db.commit()
        version = await apply_migrations(db)
        assert version == max(v for v, _, _ in MIGRATIONS)
        return await describe(db)


async def test_legacy_schema_is_really_legacy(tmp_path):
    """Guard the fixture: the reconstructed v34 schema lacks the v35+ additions."""
    async with aiosqlite.connect(tmp_path / "legacy.db") as db:
        await db.executescript(legacy_v34_schema())
        legacy = await describe(db)
    assert "system_categories" not in legacy
    for table, cols in POST_LEGACY_COLUMNS.items():
        names = {c[0] for c in legacy[table]["columns"]}
        assert not names & set(cols), table
    timer_cols = {c[0]: c for c in legacy["timers"]["columns"]}
    assert "direction" not in timer_cols
    assert timer_cols["end_time"][2] == 1  # NOT NULL before v40


async def test_upgraded_legacy_db_matches_fresh_schema(tmp_path):
    fresh = await _fresh_db(tmp_path / "fresh.db")
    upgraded = await _upgraded_legacy_db(tmp_path / "legacy.db")

    assert sorted(upgraded) == sorted(fresh), "table sets differ"
    for key in fresh:
        assert upgraded[key] == fresh[key], f"schema drift in {key}"


async def test_every_migration_is_a_noop_on_fresh_schema(tmp_path):
    """
    Running every migration (legacy ones included) against SCHEMA must not
    change it. A difference means a migration adds something SCHEMA lacks,
    i.e. fresh databases are missing it (this caught sector_maps.bg_opacity).
    """
    fresh = await _fresh_db(tmp_path / "fresh.db")
    async with aiosqlite.connect(tmp_path / "all.db") as db:
        await db.executescript(SCHEMA)
        await db.commit()
        for _version, _description, migration_fn in MIGRATIONS:
            await migration_fn(db)
            await db.commit()
        everything = await describe(db)

    assert sorted(everything) == sorted(fresh)
    for key in fresh:
        assert everything[key] == fresh[key], f"SCHEMA is missing what migrations add to {key}"


async def test_fresh_v42_database_gains_bg_opacity(tmp_path):
    """Databases created fresh before the SCHEMA fix are repaired by v43."""
    schema_without = SCHEMA.replace("    bg_opacity REAL NOT NULL DEFAULT 1.0,\n", "")
    assert schema_without != SCHEMA
    async with aiosqlite.connect(tmp_path / "old_fresh.db") as db:
        await db.executescript(schema_without)
        await db.execute(
            "CREATE TABLE _schema_version (version INTEGER NOT NULL, "
            "applied_at TEXT NOT NULL DEFAULT (datetime('now')), description TEXT)"
        )
        await db.execute("INSERT INTO _schema_version (version) VALUES (42)")
        await db.commit()
        await apply_migrations(db)
        cols = {row[1] for row in await db.execute_fetchall("PRAGMA table_info(sector_maps)")}
    assert "bg_opacity" in cols


async def test_fresh_db_is_stamped_at_latest(tmp_path):
    async with aiosqlite.connect(tmp_path / "fresh.db") as db:
        await db.executescript(SCHEMA)
        version = await apply_migrations(db)
    assert version >= LEGACY_VERSION
    assert version == max(v for v, _, _ in MIGRATIONS)


async def test_assets_stuck_after_firing_become_ready(tmp_path):
    """v47 frees assets that firing or running dry left not ready, and keeps a GM's own hold."""
    async with aiosqlite.connect(tmp_path / "stuck.db") as db:
        await db.executescript(SCHEMA)
        await db.execute("INSERT INTO ships (id, name) VALUES ('s', 'Test')")
        for asset_id, ammo, ammo_max, cooldown_until in [
            ("cooled", 5, 10, "2026-01-01T00:00:00+00:00"), ("empty", 0, 10, None), ("fired", 0, 0, None), ("held", 5, 10, None)
        ]:
            await db.execute(
                "INSERT INTO assets (id, ship_id, name, asset_type, is_ready, ammo_current, ammo_max, cooldown_until) "
                "VALUES (?, 's', ?, 'laser', 0, ?, ?, ?)",
                (asset_id, asset_id, ammo, ammo_max, cooldown_until),
            )
        await db.execute(
            "INSERT INTO events (id, ship_id, type, message, data) "
            "VALUES ('e', 's', 'weapon_fired', 'x', '{\"asset_id\": \"fired\"}')"
        )
        await next(fn for version, _, fn in MIGRATIONS if version == 47)(db)
        rows = await db.execute_fetchall("SELECT id FROM assets WHERE is_ready = 1")
    assert {row[0] for row in rows} == {"cooled", "empty", "fired"}


async def test_old_demo_widget_and_scenario_names_are_cleaned_up(tmp_path):
    """v48 replaces a widget type that never existed; v49 hides past scenario names from players."""
    async with aiosqlite.connect(tmp_path / "clean.db") as db:
        await db.executescript(SCHEMA)
        await db.execute("INSERT INTO ships (id, name) VALUES ('s', 'Test')")
        await db.execute(
            "INSERT INTO panels (id, ship_id, name, slug, station_group) VALUES ('p', 's', 'P', 'p', 'command')"
        )
        for widget in ("environment_summary", "title"):
            await db.execute("INSERT INTO widget_instances (id, panel_id, widget_type) VALUES (?, 'p', ?)", (widget, widget))
        for event in ("scenario_executed", "alert"):
            await db.execute("INSERT INTO events (id, ship_id, type, message) VALUES (?, 's', ?, 'x')", (event, event))
        await db.execute(
            "INSERT INTO events (id, ship_id, type, message, transmitted, data)"
            " VALUES ('posture', 's', 'posture_change', 'x', 1, ?)",
            ('{"posture": "red", "reason": "Scenario: The captain is a traitor"}',),
        )
        for version, _, migrate in MIGRATIONS:
            if version in (48, 49):
                await migrate(db)
        widgets = await db.execute_fetchall("SELECT widget_type FROM widget_instances ORDER BY id")
        visible = await db.execute_fetchall("SELECT id, data FROM events WHERE transmitted = 1 ORDER BY id")
    assert [w[0] for w in widgets] == ["system_dependencies", "title"]
    assert [e[0] for e in visible] == ["alert", "posture"]
    assert json.loads(visible[1][1]) == {"posture": "red", "reason": None}


# --- Upgrades that fail ---


async def _tables(path) -> set[str]:
    async with aiosqlite.connect(path) as db:
        return {r[0] for r in await db.execute_fetchall("SELECT name FROM sqlite_master WHERE type = 'table'")}


async def _legacy_file(path) -> None:
    """A database from before version tracking, with one ship that has a timer."""
    async with aiosqlite.connect(path) as db:
        await db.executescript(legacy_v34_schema())
        await db.execute("INSERT INTO ships (id, name) VALUES ('s', 'Old Ship')")
        await db.execute("INSERT INTO timers (id, ship_id, label, end_time) VALUES ('t', 's', 'Jump', '2026-01-01')")
        await db.commit()


async def test_failed_migration_is_undone_and_the_next_start_succeeds(tmp_path, monkeypatch):
    # Given an upgrade whose last step rebuilds a table and breaks halfway
    path = tmp_path / "starship.db"
    await _legacy_file(path)
    monkeypatch.setattr(database, "DB_PATH", str(path))
    last = MIGRATIONS[-1][0]

    async def breaks_halfway(db):
        await db.execute("CREATE TABLE timers_new (id TEXT)")
        await db.execute("DROP TABLE timers")
        raise ValueError("boom")

    broken = [*MIGRATIONS, (last + 1, "Breaks", breaks_halfway)]
    monkeypatch.setattr(migrations, "MIGRATIONS", broken)
    # When the app starts
    with pytest.raises(RuntimeError, match=f"v{last + 1}.*undone"):
        await database.init_db()
    # Then the step left nothing behind, and a fixed release starts with the data intact
    assert "timers_new" not in await _tables(path)
    assert "timers" in await _tables(path)
    monkeypatch.setattr(migrations, "MIGRATIONS", MIGRATIONS)
    await database.init_db()
    async with aiosqlite.connect(path) as db:
        assert await db.execute_fetchall("SELECT id, label FROM timers") == [("t", "Jump")]


async def test_rebuilding_a_table_keeps_the_rows_that_point_at_it(tmp_path):
    """Dropping the old table must not cascade, even when the caller has foreign keys on."""
    async with aiosqlite.connect(tmp_path / "old.db") as db:
        old_key = "REFERENCES cargo_categories(id)"
        await db.executescript(SCHEMA.replace(f"{old_key} ON DELETE SET NULL", old_key))
        await db.execute("INSERT INTO ships (id, name) VALUES ('s', 'Test')")
        await db.execute("INSERT INTO cargo (id, ship_id, name) VALUES ('c', 's', 'Crate')")
        await db.execute("INSERT INTO cargo_bays (id, ship_id, name) VALUES ('b', 's', 'Bay')")
        await db.execute("INSERT INTO cargo_placements (id, cargo_id, bay_id, x, y) VALUES ('p', 'c', 'b', 0, 0)")
        await db.commit()
        await db.execute("PRAGMA foreign_keys = ON")
        await apply_migrations(db)
        assert await db.execute_fetchall("SELECT id, cargo_id FROM cargo_placements") == [("p", "c")]
        assert await db.execute_fetchall("PRAGMA foreign_key_check") == []
        assert (await db.execute_fetchall("PRAGMA foreign_keys"))[0][0] == 1


async def test_database_is_copied_before_an_upgrade_only(tmp_path, monkeypatch):
    path = tmp_path / "starship.db"
    await _legacy_file(path)
    monkeypatch.setattr(database, "DB_PATH", str(path))
    await database.init_db()
    copies = list((tmp_path / "backups").iterdir())
    assert len(copies) == 1
    # The copy is the database as it was: the old columns, and the data
    async with aiosqlite.connect(copies[0]) as db:
        assert await db.execute_fetchall("SELECT name FROM ships") == [("Old Ship",)]
        assert "category_id" not in {r[1] for r in await db.execute_fetchall("PRAGMA table_info(system_states)")}
    copies[0].unlink()
    # A start with nothing to upgrade makes no copy
    await database.init_db()
    assert list((tmp_path / "backups").iterdir()) == []


async def test_new_database_makes_no_copy(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DB_PATH", str(tmp_path / "starship.db"))
    await database.init_db()
    assert not (tmp_path / "backups").exists()


async def test_v50_clears_links_on_delete_and_keeps_data_and_indexes(tmp_path):
    old = SCHEMA
    for parent in ("incidents", "contacts", "events", "cargo_categories"):
        for col in ("    incident_id", "    contact_id", "    event_id", "    category_id"):
            old_key = f"{col} TEXT REFERENCES {parent}(id)"
            old = old.replace(f"{old_key} ON DELETE SET NULL", old_key)
    assert old.count("ON DELETE SET NULL") == SCHEMA.count("ON DELETE SET NULL") - 4
    async with aiosqlite.connect(tmp_path / "current.db") as db:
        await db.executescript(SCHEMA)
        current = await describe(db)
    async with aiosqlite.connect(tmp_path / "old.db") as db:
        await db.executescript(old)
        await db.execute("INSERT INTO ships (id, name) VALUES ('s', 'Test')")
        await db.execute("INSERT INTO incidents (id, ship_id, name, severity) VALUES ('i', 's', 'Fire', 'major')")
        await db.execute(
            "INSERT INTO tasks (id, ship_id, incident_id, title, station)"
            " VALUES ('t', 's', 'i', 'Put it out', 'engineering')"
        )
        await db.commit()
        await dict((v, fn) for v, _, fn in MIGRATIONS)[50](db)
        await db.commit()
        assert await describe(db) == current
        await db.execute("PRAGMA foreign_keys = ON")
        await db.execute("DELETE FROM incidents")
        assert await db.execute_fetchall("SELECT id, incident_id, title FROM tasks") == [("t", None, "Put it out")]


async def test_v51_removes_deleted_systems_from_dependency_lists(tmp_path):
    async with aiosqlite.connect(tmp_path / "links.db") as db:
        await db.executescript(SCHEMA)
        await db.execute("INSERT INTO ships (id, name) VALUES ('s', 'Test')")
        rows = {"a": "[]", "b": '["gone", "a"]', "c": '["a", "b"]', "d": "not json"}
        for system_id, depends_on in rows.items():
            await db.execute(
                "INSERT INTO system_states (id, ship_id, name, depends_on) VALUES (?, 's', ?, ?)",
                (system_id, system_id, depends_on),
            )
        await dict((v, fn) for v, _, fn in MIGRATIONS)[51](db)
        after = dict(await db.execute_fetchall("SELECT id, depends_on FROM system_states"))
    assert after == {"a": "[]", "b": '["a"]', "c": '["a", "b"]', "d": "not json"}


async def test_v57_draws_the_demo_decks_and_leaves_the_gms_own_work(uploads_dir):
    # Given a demo ship where the GM uploaded one deck picture and moved one marker
    async with aiosqlite.connect(":memory:") as db:
        await db.executescript(SCHEMA)
        await db.execute("INSERT INTO ships (id, name) VALUES ('s', 'Demo')")
        await db.executemany(
            "INSERT INTO holomap_layers (id, ship_id, name, image_url) VALUES (?, 's', ?, ?)",
            [
                ("d1", "Deck 1 - Command", "placeholder"),
                ("d3", "Deck 3 - Engineering", "placeholder"),
                ("d4", "Deck 4 - Cargo", "/uploads/holomap/mine.png"),
                ("own", "Attic", "placeholder"),
            ],
        )
        await db.executemany(
            "INSERT INTO holomap_markers (id, layer_id, type, label, x, y) VALUES (?, ?, 'other', ?, ?, ?)",
            [
                ("bridge", "d1", "Bridge", 0.5, 0.15),
                ("moved", "d1", "Crew Quarters", 0.9, 0.9),
                ("cargo", "d4", "Unstable Cargo", 0.3, 0.5),
            ],
        )
        # When the update runs, twice
        update = {version: step for version, _, step in MIGRATIONS}[57]
        await update(db)
        await update(db)
        # Then only the two untouched demo decks got a plan
        urls = dict(await db.execute_fetchall("SELECT id, image_url FROM holomap_layers"))
        assert (urls["d4"], urls["own"]) == ("/uploads/holomap/mine.png", "placeholder")
        files = {path.name: path.read_text() for path in (uploads_dir / "holomap").iterdir()}
        assert set(files) == {Path(urls["d1"]).name, Path(urls["d3"]).name}
        assert "Bridge" in files[Path(urls["d1"]).name]
        assert "Reactor core" in files[Path(urls["d3"]).name]
        # And only the marker that was still in its first place moved
        spots = {i: (x, y) for i, x, y in await db.execute_fetchall("SELECT id, x, y FROM holomap_markers")}
        assert spots == {"bridge": (0.5, 0.12), "moved": (0.9, 0.9), "cargo": (0.3, 0.5)}


async def test_v58_allows_suspicious_radar_contacts_and_keeps_the_old_ones(tmp_path):
    # Given a database whose table refuses the value
    old = SCHEMA.replace(
        "iff IN ('friendly', 'neutral', 'suspicious', 'hostile', 'unknown')",
        "iff IN ('friendly', 'hostile', 'neutral', 'unknown')",
    )
    async with aiosqlite.connect(tmp_path / "contacts.db") as db:
        await db.executescript(old)
        await db.execute("INSERT INTO ships (id, name) VALUES ('s', 'Test')")
        await db.execute("INSERT INTO sensor_contacts (id, ship_id, label, iff) VALUES ('c', 's', 'Raider', 'hostile')")
        await db.commit()
        reclassify = "UPDATE sensor_contacts SET iff = 'suspicious' WHERE id = 'c'"
        with pytest.raises(aiosqlite.IntegrityError):
            await db.execute(reclassify)
        # When it is updated
        await dict((v, fn) for v, _, fn in MIGRATIONS)[58](db)
        # Then the contact is still there with its indexes, and takes the value
        contacts = await db.execute_fetchall("SELECT label, iff FROM sensor_contacts")
        assert [tuple(row) for row in contacts] == [("Raider", "hostile")]
        indexes = await db.execute_fetchall(
            "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'sensor_contacts' AND sql IS NOT NULL"
        )
        assert len(indexes) == 3
        await db.execute(reclassify)
