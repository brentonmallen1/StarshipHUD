"""
Undo for scenario runs.

While a scenario runs, ``UndoRecorder`` notes the old values of the fields it is about
to change. Only those fields are kept, not a copy of the ship: a copy would also undo
what players did since the run, such as moving cargo.

``undo_run`` puts the old values back and removes the log entries players saw.
Nothing here commits; callers own the transaction.
"""

import json
import uuid
from dataclasses import dataclass
from typing import Any

import aiosqlite

from app.models.scenario import ScenarioRunRecord, UndoChange, UndoState
from app.services.errors import NotFoundError
from app.services.events import emit_event, now_iso
from app.services.system_states import apply_system_state_update

# Runs kept per ship; older ones can no longer be undone
MAX_UNDO_RUNS = 10


@dataclass(frozen=True)
class _Kind:
    """Where one kind of change lives, and which of its fields a scenario sets."""

    table: str
    fields: tuple[str, ...]
    key: str = "id"
    # Put back with the fields, but not shown or compared with the ship as it is now
    details: tuple[str, ...] = ()
    touched: str | None = "updated_at"


_KINDS = {
    "system": _Kind("system_states", ("status", "value")),
    "posture": _Kind("posture_state", ("posture",), "ship_id", ("roe", "posture_set_at", "posture_set_by")),
    "hail": _Kind("posture_state", ("hail_active",), "ship_id"),
    "transmission": _Kind("events", ("transmitted",), touched=None),
    "holomap_marker": _Kind("holomap_markers", ("visible",)),
    "sensor_contact": _Kind("sensor_contacts", ("visible",), touched="last_updated_at"),
}


async def _read(db: aiosqlite.Connection, kind: str, target: str) -> dict[str, Any] | None:
    spec = _KINDS[kind]
    cursor = await db.execute(
        f"SELECT {', '.join(spec.fields + spec.details)} FROM {spec.table} WHERE {spec.key} = ?", (target,)
    )
    row = await cursor.fetchone()
    return dict(row) if row else None


def _differs(kind: str, a: dict, b: dict) -> bool:
    return any(a[f] != b[f] for f in _KINDS[kind].fields)


class UndoRecorder:
    """Collects the old values during one run."""

    def __init__(self, db: aiosqlite.Connection, ship_id: str):
        self.db = db
        self.ship_id = ship_id
        self._before: dict[tuple[str, str], tuple[str, dict]] = {}

    async def remember(self, kind: str, target: str, name: str) -> None:
        """Call before writing. Only the first call per target counts: later ones see the scenario's own values."""
        if (kind, target) not in self._before:
            before = await _read(self.db, kind, target)
            assert before is not None, "the engine checks that the target exists"
            self._before[(kind, target)] = (name, before)

    async def save(self, scenario_name: str, event_ids: list[str], sounds: list[str]) -> None:
        """Store the run, unless it left nothing that can be undone."""
        changes = []
        for (kind, target), (name, before) in self._before.items():
            after = await _read(self.db, kind, target)
            if after is not None and before != after:
                changes.append({"kind": kind, "target": target, "name": name, "before": before, "after": after})
        if not changes and not event_ids:
            return
        await self.db.execute(
            "INSERT INTO scenario_runs (id, ship_id, scenario_name, changes, event_ids, sounds, created_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?)",
            (
                str(uuid.uuid4()),
                self.ship_id,
                scenario_name,
                json.dumps(changes),
                json.dumps(event_ids),
                json.dumps(sounds),
                now_iso(),
            ),
        )
        await self.db.execute(
            """
            DELETE FROM scenario_runs WHERE id IN (
                SELECT id FROM scenario_runs WHERE ship_id = ?
                ORDER BY created_at DESC, rowid DESC LIMIT -1 OFFSET ?
            )
            """,
            (self.ship_id, MAX_UNDO_RUNS),
        )


def _state(values: dict) -> UndoState:
    visible = next((values[f] for f in ("visible", "transmitted", "hail_active") if f in values), None)
    return UndoState(
        status=values.get("status"),
        value=values.get("value"),
        posture=values.get("posture"),
        visible=None if visible is None else bool(visible),
    )


async def _describe(db: aiosqlite.Connection, change: dict) -> UndoChange:
    now = await _read(db, change["kind"], change["target"])
    max_value = None
    if change["kind"] == "system" and now:
        cursor = await db.execute("SELECT max_value FROM system_states WHERE id = ?", (change["target"],))
        max_value = (await cursor.fetchone())["max_value"]
    return UndoChange(
        kind=change["kind"],
        target_id=change["target"],
        name=change["name"],
        now=_state(now) if now else None,
        after_undo=_state(change["before"]),
        set_by_scenario=_state(change["after"]),
        changed_since=now is None or _differs(change["kind"], now, change["after"]),
        max_value=max_value,
    )


async def list_runs(db: aiosqlite.Connection, ship_id: str) -> list[ScenarioRunRecord]:
    """The runs that can still be undone, newest first, compared with the ship as it is now."""
    cursor = await db.execute(
        "SELECT * FROM scenario_runs WHERE ship_id = ? ORDER BY created_at DESC, rowid DESC", (ship_id,)
    )
    runs = []
    for row in await cursor.fetchall():
        events = await db.execute(
            "SELECT type, severity, message FROM events WHERE id IN (SELECT value FROM json_each(?))"
            " ORDER BY created_at, rowid",
            (row["event_ids"],),
        )
        changes = [await _describe(db, change) for change in json.loads(row["changes"])]
        runs.append(
            ScenarioRunRecord(
                id=row["id"],
                scenario_name=row["scenario_name"],
                created_at=row["created_at"],
                # Setting the condition the ship already had changes only its details: nothing to show
                changes=[c for c in changes if c.changed_since or c.after_undo != c.set_by_scenario],
                events=[dict(event) for event in await events.fetchall()],
                sounds=json.loads(row["sounds"]),
            )
        )
    return runs


async def undo_run(db: aiosqlite.Connection, run_id: str) -> None:
    """Put back what a run changed. Targets deleted since the run are skipped."""
    # Deleting the run claims it, so a double click undoes it once
    cursor = await db.execute("DELETE FROM scenario_runs WHERE id = ? RETURNING *", (run_id,))
    run = await cursor.fetchone()
    if run is None:
        raise NotFoundError("This scenario run was already undone")

    for change in json.loads(run["changes"]):
        kind, target, before = change["kind"], change["target"], change["before"]
        if kind == "system":
            try:
                # Through the shared update, because the maximum may be lower than it was
                await apply_system_state_update(db, target, before, emit_events=False)
            except NotFoundError:
                pass
            continue
        spec = _KINDS[kind]
        values = dict(before)
        if spec.touched:
            values[spec.touched] = now_iso()
        await db.execute(
            f"UPDATE {spec.table} SET {', '.join(f'{column} = ?' for column in values)} WHERE {spec.key} = ?",
            [*values.values(), target],
        )
    await db.execute("DELETE FROM events WHERE id IN (SELECT value FROM json_each(?))", (run["event_ids"],))
    await emit_event(
        db, run["ship_id"], "scenario_undone", f"Scenario undone: {run['scenario_name']}", transmitted=False
    )
