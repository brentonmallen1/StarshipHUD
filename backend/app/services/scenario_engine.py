"""
Scenario engine: runs a scenario's actions against its ship.

Execution and rehearsal share the same action handlers; rehearsal is a dry run of them,
so the preview it returns is exactly what execution would do.

- Waits split a scenario into steps (see ``scenario_timeline``). ``execute_scenario``
  checks all of them, runs the first and leaves the rest to ``run_due_steps``.

- Every target is scoped to the scenario's ship (another ship's records are "not found").
- System changes go through ``apply_system_state_update`` (custom thresholds, clamping,
  status_change/cascade_failure events) -- the same path as PATCH /system-states.
- A step is all-or-nothing: its actions run inside a savepoint and any failure rolls
  the step back and raises ``ScenarioExecutionError``. A dry run instead collects
  every problem in ``errors`` and writes nothing.
- Each handler calls ``_remember`` before it writes, so the run can be undone
  (see ``scenario_undo``).
"""

import json
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

import aiosqlite
from pydantic import ValidationError as PydanticValidationError

from app.models.scenario import (
    SCENARIO_ACTION_TYPES,
    AdjustValueAction,
    EmitEventAction,
    EventPreview,
    InitiateHailAction,
    PlayAudioAction,
    PlaySoundboardAction,
    PosturePreview,
    ScenarioExecuteResult,
    ScenarioRehearsalResult,
    SetPostureAction,
    SetStatusAction,
    SetValueAction,
    StopAudioAction,
    SystemStatePreview,
    ToggleHolomapMarkerAction,
    TogglePreview,
    ToggleSensorContactAction,
    ToggleTransmissionAction,
    scenario_action_adapter,
)
from app.services import scenario_timeline
from app.services.errors import NotFoundError, ServiceError
from app.services.events import emit_event, set_transmitted
from app.services.posture import apply_posture, posture_event_message, posture_event_severity
from app.services.scenario_timeline import Run, Step, split_steps
from app.services.scenario_undo import UndoRecorder
from app.services.system_states import EventSpec, apply_system_state_update, load_ship_systems
from app.utils import safe_json_loads

logger = logging.getLogger(__name__)


class ScenarioExecutionError(ServiceError):
    """Execution failed and was rolled back; ``errors`` lists why."""

    status_code = 422

    def __init__(self, errors: list[str], *, status_code: int | None = None):
        self.errors = errors
        super().__init__(
            "Scenario not executed (no changes were applied): " + "; ".join(errors), status_code=status_code
        )


class ActionError(Exception):
    """One action can't be applied."""


def parse_scenario(row: aiosqlite.Row | dict) -> dict:
    """Parse scenario row, converting JSON fields."""
    result = dict(row)
    result["actions"] = safe_json_loads(result["actions"], default=[], field_name="actions") or []
    return result


@dataclass
class ScenarioRun:
    """What a run did (or, on a dry run, would do)."""

    scenario: dict
    dry_run: bool
    actions_executed: int = 0
    events_emitted: list[str] = field(default_factory=list)
    audio_commands: list[dict] = field(default_factory=list)
    system_changes: list[SystemStatePreview] = field(default_factory=list)
    posture_change: PosturePreview | None = None
    events_preview: list[EventPreview] = field(default_factory=list)
    toggles_preview: list[TogglePreview] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    steps_to_come: int = 0

    def to_execute_result(self) -> ScenarioExecuteResult:
        return ScenarioExecuteResult(
            scenario_id=self.scenario["id"],
            success=not self.errors,
            actions_executed=self.actions_executed,
            events_emitted=self.events_emitted,
            errors=self.errors,
            audio_commands=self.audio_commands,
            steps_to_come=self.steps_to_come,
        )

    def to_rehearsal_result(self) -> ScenarioRehearsalResult:
        return ScenarioRehearsalResult(
            scenario_id=self.scenario["id"],
            scenario_name=self.scenario["name"],
            can_execute=not self.errors,
            system_changes=self.system_changes,
            posture_change=self.posture_change,
            events_preview=self.events_preview,
            toggles_preview=self.toggles_preview,
            errors=self.errors,
            warnings=self.warnings,
        )


def describe_invalid_action(raw: Any, exc: PydanticValidationError) -> str:
    """A GM-readable reason a stored action doesn't validate."""
    action_type = raw.get("type") if isinstance(raw, dict) else None
    if action_type not in SCENARIO_ACTION_TYPES:
        return f"Unknown action type: {action_type}"
    value = raw.get("value")
    bad_fields = {err["loc"][1] if len(err["loc"]) > 1 else err["loc"][0] for err in exc.errors()}
    if action_type == "set_status" and "value" in bad_fields:
        return f"Invalid status value: {value}"
    if action_type == "set_posture" and "value" in bad_fields:
        return f"Invalid posture: {value}"
    details = "; ".join(f"{'.'.join(str(p) for p in err['loc'][1:])}: {err['msg']}" for err in exc.errors())
    return f"Invalid {action_type} action: {details}"


def _toggle(before: bool, value: bool | None) -> bool:
    return not before if value is None else bool(value)


# A toggle without a value flips whatever it finds, which a later step can't know in advance
_TOGGLE_WORDS = {True: "on", False: "off", None: "switched"}
_VISIBILITY_WORDS = {True: "shown", False: "hidden", None: "shown or hidden"}


def _percent(value: float, system: dict) -> str:
    return f"{value / system['max_value'] * 100:.0f}%"


class _Runner:
    def __init__(
        self,
        db: aiosqlite.Connection,
        run: ScenarioRun,
        systems: dict[str, dict],
        undo: UndoRecorder | None = None,
    ):
        self.db = db
        self.run = run
        self.ship_id = run.scenario["ship_id"]
        self.dry_run = run.dry_run
        self.systems = systems  # this ship's systems, updated as actions apply
        self.now = datetime.now(UTC).isoformat()
        self.undo = undo  # None on a dry run
        self.lines: list[str] = []  # what the current step does, as the GM reads it

    async def _remember(self, kind: str, target: str, name: str) -> None:
        if self.undo:
            await self.undo.remember(self.db, kind, target, name)

    async def _one(self, sql: str, *params: Any) -> aiosqlite.Row | None:
        cursor = await self.db.execute(sql, params)
        return await cursor.fetchone()

    async def _write(self, sql: str, *params: Any) -> None:
        if not self.dry_run:
            await self.db.execute(sql, params)

    def _record_events(self, specs: list[EventSpec]) -> None:
        self.run.events_preview.extend(EventPreview(type=s.type, severity=s.severity, message=s.message) for s in specs)

    async def run_step(self, step: Step) -> None:
        """Apply a step's actions. Execution stops at the first problem; a dry run collects them all."""
        self.lines = []
        for number, raw in step.actions:
            try:
                try:
                    action = scenario_action_adapter.validate_python(raw)
                except PydanticValidationError as e:
                    raise ActionError(describe_invalid_action(raw, e)) from e
                if await getattr(self, f"_{action.type}")(action) is not False:
                    self.run.actions_executed += 1
            except ActionError as e:
                if not self.dry_run:
                    raise ScenarioExecutionError([f"Action {number}: {e}"]) from e
                self.run.errors.append(str(e))

    # -- systems -------------------------------------------------------------

    async def _change_system(self, target: str, update: dict) -> None:
        if target not in self.systems:
            raise ActionError(f"System not found: {target}")
        before = dict(self.systems[target])
        await self._remember("system", target, before["name"])
        try:
            change = await apply_system_state_update(
                self.db, target, update, ship_id=self.ship_id, dry_run=self.dry_run, systems=self.systems
            )
        except ServiceError as e:
            raise ActionError(f"{before['name']}: {e.detail}") from e
        self.run.system_changes.append(
            SystemStatePreview(
                system_id=target,
                system_name=before["name"],
                before_status=before["status"],
                before_value=before["value"],
                after_status=change.after["status"],
                after_value=change.after["value"],
                max_value=change.after["max_value"],
            )
        )
        self._record_events(change.events)
        self.run.events_emitted.extend(change.event_ids)

    async def _set_status(self, action: SetStatusAction) -> None:
        await self._change_system(action.target, {"status": action.value})
        self.lines.append(f"{self.systems[action.target]['name']}: {action.value.value}")

    async def _set_value(self, action: SetValueAction) -> None:
        await self._change_system(action.target, {"value": action.value})
        system = self.systems[action.target]
        self.lines.append(f"{system['name']}: {_percent(system['value'], system)}")

    async def _adjust_value(self, action: AdjustValueAction) -> None:
        current = self.systems.get(action.target)
        if current is None:
            raise ActionError(f"System not found: {action.target}")
        await self._change_system(action.target, {"value": current["value"] + action.value})
        self.lines.append(f"{current['name']}: {'+' if action.value > 0 else ''}{_percent(action.value, current)}")

    # -- ship ----------------------------------------------------------------

    async def _set_posture(self, action: SetPostureAction) -> bool:
        row = await self._one("SELECT posture FROM posture_state WHERE ship_id = ?", self.ship_id)
        if not row:
            self.run.warnings.append("No posture state found for ship")
            return False
        posture = action.value.value
        self.lines.append(f"Ship condition: {posture.replace('_', ' ')}")
        self.run.posture_change = PosturePreview(before_posture=row["posture"], after_posture=posture)
        self.run.events_preview.append(
            EventPreview(
                type="posture_change", severity=posture_event_severity(posture), message=posture_event_message(posture)
            )
        )
        if not self.dry_run:
            await self._remember("posture", self.ship_id, "Ship condition")
            # No reason: players see this event, and the scenario's name is GM information
            event_id = await apply_posture(self.db, self.ship_id, action.value, set_by="scenario")
            self.run.events_emitted.append(event_id)
        return True

    async def _emit_event(self, action: EmitEventAction) -> None:
        data = action.data
        spec = EventSpec(
            type=data.get("type", "scenario_event"),
            severity=data.get("severity", "info"),
            message=data.get("message", "Scenario event"),
            data=data,
        )
        self._record_events([spec])
        self.lines.append(f"{'Alert' if spec.type == 'alert' else 'Ship log'}: {spec.message}")
        if not self.dry_run:
            self.run.events_emitted.append(
                await emit_event(self.db, self.ship_id, spec.type, spec.message, severity=spec.severity, data=data)
            )

    async def _initiate_hail(self, action: InitiateHailAction) -> None:
        row = await self._one("SELECT hail_active FROM posture_state WHERE ship_id = ?", self.ship_id)
        if not row:
            raise ActionError("No posture state found for ship")
        before = bool(row["hail_active"])
        after = _toggle(before, action.value)
        self.run.toggles_preview.append(
            TogglePreview(
                target_type="hail",
                target_id=self.ship_id,
                target_name="Incoming Hail",
                before_visible=before,
                after_visible=after,
            )
        )
        self.lines.append(f"Incoming hail: {_TOGGLE_WORDS[action.value]}")
        await self._remember("hail", self.ship_id, "Incoming Hail")
        await self._write(
            "UPDATE posture_state SET hail_active = ?, updated_at = ? WHERE ship_id = ?",
            1 if after else 0,
            self.now,
            self.ship_id,
        )

    # -- visibility toggles --------------------------------------------------

    async def _toggle_transmission(self, action: ToggleTransmissionAction) -> None:
        row = await self._one(
            "SELECT message, transmitted FROM events WHERE id = ? AND ship_id = ?", action.target, self.ship_id
        )
        if not row:
            raise ActionError(f"Transmission not found: {action.target}")
        before = bool(row["transmitted"])
        after = _toggle(before, action.value)
        self.run.toggles_preview.append(
            TogglePreview(
                target_type="transmission",
                target_id=action.target,
                target_name=row["message"] or action.target,
                before_visible=before,
                after_visible=after,
            )
        )
        self.lines.append(f"{row['message'] or action.target}: {_VISIBILITY_WORDS[action.value]}")
        await self._remember("transmission", action.target, row["message"] or action.target)
        if not self.dry_run:
            await set_transmitted(self.db, action.target, after)

    async def _toggle_holomap_marker(self, action: ToggleHolomapMarkerAction) -> None:
        row = await self._one(
            """
            SELECT m.label, m.visible FROM holomap_markers m
            JOIN holomap_layers l ON m.layer_id = l.id
            WHERE m.id = ? AND l.ship_id = ?
            """,
            action.target,
            self.ship_id,
        )
        if not row:
            raise ActionError(f"Holomap marker not found: {action.target}")
        before = bool(row["visible"])
        after = _toggle(before, action.value)
        self.run.toggles_preview.append(
            TogglePreview(
                target_type="holomap_marker",
                target_id=action.target,
                target_name=row["label"] or action.target,
                before_visible=before,
                after_visible=after,
            )
        )
        self.lines.append(f"{row['label'] or action.target}: {_VISIBILITY_WORDS[action.value]}")
        await self._remember("holomap_marker", action.target, row["label"] or action.target)
        await self._write(
            "UPDATE holomap_markers SET visible = ?, updated_at = ? WHERE id = ?",
            1 if after else 0,
            self.now,
            action.target,
        )

    async def _toggle_sensor_contact(self, action: ToggleSensorContactAction) -> None:
        row = await self._one(
            "SELECT label, visible FROM sensor_contacts WHERE id = ? AND ship_id = ?", action.target, self.ship_id
        )
        if not row:
            raise ActionError(f"Sensor contact not found: {action.target}")
        before = bool(row["visible"])
        after = _toggle(before, action.value)
        self.run.toggles_preview.append(
            TogglePreview(
                target_type="sensor_contact",
                target_id=action.target,
                target_name=row["label"] or action.target,
                before_visible=before,
                after_visible=after,
            )
        )
        self.lines.append(f"{row['label'] or action.target}: {_VISIBILITY_WORDS[action.value]}")
        await self._remember("sensor_contact", action.target, row["label"] or action.target)
        await self._write(
            "UPDATE sensor_contacts SET visible = ?, last_updated_at = ? WHERE id = ?",
            1 if after else 0,
            self.now,
            action.target,
        )

    # -- audio (commands for the GM's browser; no DB changes) ----------------

    def _command_play(self, audio_url: str | None, loop: bool, name: str) -> None:
        self.run.audio_commands.append({"command": "play", "audio_url": audio_url, "loop": loop, "name": name})
        self.lines.append(f"Sound: {name}")

    async def _play_audio(self, action: PlayAudioAction) -> None:
        if not action.target:
            raise ActionError("play_audio has no audio file selected")
        self._command_play(action.target, bool(action.data.get("loop", False)), action.target.split("/")[-1])

    async def _play_soundboard(self, action: PlaySoundboardAction) -> None:
        row = await self._one(
            """
            SELECT wi.config FROM widget_instances wi
            JOIN panels p ON wi.panel_id = p.id
            WHERE wi.id = ? AND p.ship_id = ?
            """,
            action.target,
            self.ship_id,
        )
        if not row:
            raise ActionError(f"Widget {action.target} not found or not owned by this ship")
        config = safe_json_loads(row["config"], default={}, field_name="config") or {}
        button = next((b for b in config.get("buttons", []) if b.get("id") == action.value), None)
        if not button:
            raise ActionError(f"Button {action.value} not found in soundboard widget")
        self._command_play(button.get("audioUrl"), button.get("loop", False), button.get("label", ""))

    async def _stop_audio(self, action: StopAudioAction) -> None:
        self.run.audio_commands.append({"command": "stop"})
        self.lines.append("Sound: stop")


async def load_scenario(db: aiosqlite.Connection, scenario_id: str) -> dict:
    cursor = await db.execute("SELECT * FROM scenarios WHERE id = ?", (scenario_id,))
    row = await cursor.fetchone()
    if not row:
        raise NotFoundError("Scenario not found")
    return parse_scenario(row)


@asynccontextmanager
async def _all_or_nothing(db: aiosqlite.Connection, scenario_id: str) -> AsyncIterator[None]:
    """
    Undo everything the block did if it fails, as ``ScenarioExecutionError`` (422 for an
    action that can't be applied, 500 for an unexpected error).

    A savepoint, because the caller may already have a transaction open.
    """
    await db.execute("SAVEPOINT scenario_run")
    try:
        # A write that changes nothing, to wait for the write lock here. SQLite refuses a
        # transaction that reads first and writes after someone else has saved, without waiting
        await db.execute("UPDATE scenarios SET id = id WHERE id = ?", (scenario_id,))
        yield
    except BaseException as e:
        await db.execute("ROLLBACK TO scenario_run")
        await db.execute("RELEASE scenario_run")
        if isinstance(e, ScenarioExecutionError):
            raise
        if isinstance(e, Exception):
            logger.exception("Scenario %s failed", scenario_id)
            raise ScenarioExecutionError([f"Unexpected error: {e}"], status_code=500) from e
        raise
    await db.execute("RELEASE scenario_run")


async def _run_next_step(db: aiosqlite.Connection, run: Run) -> ScenarioRun:
    """Run the next step of a scenario: all of it, or none."""
    scenario, step = run.scenario, run.steps[run.done]
    result = ScenarioRun(scenario=scenario, dry_run=False)
    async with _all_or_nothing(db, scenario["id"]):
        if run.stopped:  # while this waited for the write lock
            return result
        runner = _Runner(db, result, await load_ship_systems(db, scenario["ship_id"]), run.undo)
        await runner.run_step(step)
        # Before the entry below, which stays after an undo: it is the GM's record of the run
        await run.undo.save(
            db, result.events_emitted, [c["name"] for c in result.audio_commands if c["command"] == "play"]
        )
        part = f" (step {run.done + 1} of {len(run.steps)})" if run.timed else ""
        result.events_emitted.append(
            await emit_event(
                db,
                scenario["ship_id"],
                "scenario_executed",
                f"Scenario executed: {scenario['name']}{part}",
                # GM only: the title gives the plot away. GM screens also read the sounds
                # to play from here, so they play however the scenario was started.
                data={
                    "scenario_id": scenario["id"],
                    "actions_executed": result.actions_executed,
                    "audio_commands": result.audio_commands,
                },
                transmitted=False,
            )
        )
    run.done += 1
    return result


async def execute_scenario(db: aiosqlite.Connection, scenario_id: str) -> ScenarioRun:
    """
    Run a scenario's first step now and leave timed ones to ``run_due_steps``.

    The caller commits.
    """
    scenario = await load_scenario(db, scenario_id)
    steps, wait_errors = split_steps(scenario["actions"])
    run = Run(scenario, steps)
    if run.timed or wait_errors:
        # A mistake in the last step should show before the first one reaches the players
        check = await _dry_run(db, scenario, steps, wait_errors)
        if check.errors:
            raise ScenarioExecutionError(check.errors)
    # A scenario that opens with a wait has nothing to do yet
    result = ScenarioRun(scenario=scenario, dry_run=False) if steps[0].at > 0 else await _run_next_step(db, run)
    if run.waiting:
        scenario_timeline.add(run)
        result.steps_to_come = len(steps) - run.done
    return result


async def run_due_steps(db: aiosqlite.Connection) -> bool:
    """Run every timed step whose moment has come; returns whether there were any."""
    ran = False
    while run := scenario_timeline.next_due():
        ran = True
        ship_id, step = run.scenario["ship_id"], f"step {run.done + 1} of {len(run.steps)}"
        cursor = await db.execute("SELECT 1 FROM ships WHERE id = ?", (ship_id,))
        if not await cursor.fetchone():
            scenario_timeline.forget(run)
            continue
        try:
            await _run_next_step(db, run)
            await db.commit()
        except Exception as e:
            await db.rollback()
            # Set first: a run without it stays due, and this loop would never end
            run.error = "; ".join(e.errors) if isinstance(e, ScenarioExecutionError) else str(e)
            await emit_event(
                db,
                ship_id,
                "scenario_failed",
                f"Scenario stopped at {step}: {run.scenario['name']}. {run.error}",
                severity="warning",
                transmitted=False,
            )
            await db.commit()
            continue
        if not run.waiting:
            scenario_timeline.forget(run)
    return ran


async def _dry_run(db: aiosqlite.Connection, scenario: dict, steps: list[Step], errors: list[str]) -> ScenarioRun:
    """What every step would do, without writing. Also fills in each step's ``lines``."""
    result = ScenarioRun(scenario=scenario, dry_run=True, errors=list(errors))
    runner = _Runner(db, result, await load_ship_systems(db, scenario["ship_id"]))
    for step in steps:
        await runner.run_step(step)
        step.lines = runner.lines
    result.events_preview.append(
        EventPreview(type="scenario_executed", severity="info", message=f"Scenario executed: {scenario['name']}")
    )
    return result


async def rehearse_scenario(db: aiosqlite.Connection, scenario_id: str) -> ScenarioRun:
    """Preview a scenario: a dry run of the code that executes it."""
    scenario = await load_scenario(db, scenario_id)
    return await _dry_run(db, scenario, *split_steps(scenario["actions"]))


def dump_actions(actions: list) -> str:
    """Serialize validated actions for storage."""
    return json.dumps([a.model_dump(mode="json") if hasattr(a, "model_dump") else a for a in actions])
