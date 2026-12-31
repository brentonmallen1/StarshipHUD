"""
Undo for scenario runs.

While a scenario runs, ``UndoRecorder`` notes the old values of the fields it is about
to change. A timed scenario keeps one recorder for all its steps, so one undo reverts
them together. Only those fields are kept, not a copy of the ship: a copy would also undo
what players did since the run, such as moving cargo.

``undo_run`` puts the old values back and removes the log entries players saw.
Nothing here commits; callers own the transaction.
"""

import json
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
    "transmission": _Kind("events", ("transmitted",), details=("transmitted_at",), touched=None),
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

    def __init__(self, ship_id: str, scenario_name: str, run_id: str):
        self.ship_id = ship_id
        self.scenario_name = scenario_name
        self.run_id = run_id
        self.created_at = now_iso()
        self._changes: dict[tuple[str, str], dict] = {}
        self._touched: set[tuple[str, str]] = set()  # by the current step
        self._event_ids: list[str] = []
        self._sounds: list[str] = []

    async def remember(self, db: aiosqlite.Connection, kind: str, target: str, name: str) -> None:
        """
        Call before writing. Only the first call per target counts: undo goes back to before
        the scenario, even past an edit someone made between two of its steps.
        """
        self._touched.add((kind, target))
        if (kind, target) not in self._changes:
            before = await _read(db, kind, target)
            assert before is not None, "the engine checks that the target exists"
            self._changes[(kind, target)] = {
                "kind": kind,
                "target": target,
                "name": name,
                "before": before,
                "read_at": now_iso(),
                "wrote": [],  # its value after each step, for _forget_effects
            }

    async def save(self, db: aiosqlite.Connection, event_ids: list[str], sounds: list[str]) -> None:
        """Store the run after a step, unless it left nothing that can be undone."""
        # Replaces what the step before saved. Another run may have corrected that since
        cursor = await db.execute("DELETE FROM scenario_runs WHERE id = ? RETURNING changes", (self.run_id,))
        if row := await cursor.fetchone():
            for stored in json.loads(row["changes"]):
                self._changes[(stored["kind"], stored["target"])]["before"] = stored["before"]
        # Only what this step touched: reading the rest again would take an edit the GM
        # made between two steps for the scenario's own
        for kind, target in self._touched:
            change = self._changes[(kind, target)]
            change["after"] = await _read(db, kind, target)
            change["wrote"].append(change["after"])
            if not _differs(kind, change["before"], change["after"]):
                # This run undid its own change, and may keep no record of it to correct others later
                await _forget_effects(db, self.ship_id, change)
        self._touched.clear()
        self._event_ids += event_ids
        self._sounds += sounds
        changes = [c for c in self._changes.values() if c["before"] != c["after"]]
        if not changes and not self._event_ids:
            return
        await db.execute(
            "INSERT INTO scenario_runs (id, ship_id, scenario_name, changes, event_ids, sounds, created_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?)",
            (
                self.run_id,
                self.ship_id,
                self.scenario_name,
                json.dumps(changes),
                json.dumps(self._event_ids),
                json.dumps(self._sounds),
                self.created_at,
            ),
        )
        await db.execute(
            """
            DELETE FROM scenario_runs WHERE id IN (
                SELECT id FROM scenario_runs WHERE ship_id = ? ORDER BY rowid DESC LIMIT -1 OFFSET ?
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
    """The runs that can still be undone, latest first, compared with the ship as it is now."""
    # Every step inserts its run again, so rowid follows the last step, not the start
    cursor = await db.execute("SELECT * FROM scenario_runs WHERE ship_id = ? ORDER BY rowid DESC", (ship_id,))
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


async def _forget_effects(db: aiosqlite.Connection, ship_id: str, undone: dict) -> None:
    """
    Correct the other runs that found a value which the undone change had written: undoing
    them must not bring it back. Timed runs overlap, so no order of undoing avoids this.
    """
    cursor = await db.execute("SELECT id, changes FROM scenario_runs WHERE ship_id = ?", (ship_id,))
    for row in await cursor.fetchall():
        changes = json.loads(row["changes"])
        for change in changes:
            if (
                (change["kind"], change["target"]) == (undone["kind"], undone["target"])
                and change.get("read_at", "") > undone["read_at"]
                and any(not _differs(change["kind"], change["before"], wrote) for wrote in undone["wrote"])
            ):
                change["before"] = undone["before"]
                await db.execute("UPDATE scenario_runs SET changes = ? WHERE id = ?", (json.dumps(changes), row["id"]))


async def undo_run(db: aiosqlite.Connection, run_id: str) -> None:
    """Put back what a run changed. Targets deleted since the run are skipped."""
    # Deleting the run claims it, so a double click undoes it once
    cursor = await db.execute("DELETE FROM scenario_runs WHERE id = ? RETURNING *", (run_id,))
    run = await cursor.fetchone()
    if run is None:
        raise NotFoundError("This scenario run was already undone")

    for change in json.loads(run["changes"]):
        kind, target, before = change["kind"], change["target"], change["before"]
        if "wrote" in change:  # not in runs stored before scenarios had timed steps
            await _forget_effects(db, run["ship_id"], change)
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
