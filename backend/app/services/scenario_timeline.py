"""
The timed part of scenarios: splitting one into steps at its waits, and the runs that
still have steps to come.

Runs live in memory only. After a restart the remaining steps must not run, because
nobody can say how much of the scene the table has already played past. Like the live
updates, this assumes a single application process.
"""

import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from pydantic import ValidationError as PydanticValidationError

from app.models.scenario import RunningScenario, RunningStep, WaitAction
from app.services.errors import NotFoundError
from app.services.scenario_undo import UndoRecorder


@dataclass
class Step:
    """The actions between two waits; they happen together, ``at`` seconds after the start."""

    at: int
    # Numbered as in the editor, which doesn't count waits
    actions: list[tuple[int, Any]] = field(default_factory=list)
    lines: list[str] = field(default_factory=list)  # what happens, for the GM


def split_steps(actions: list) -> tuple[list[Step], list[str]]:
    """The steps of a scenario, always at least one, and what is wrong with its waits."""
    steps = [Step(at=0)]
    errors = []
    number = 0
    for raw in actions:
        if isinstance(raw, dict) and raw.get("type") == "wait":
            try:
                steps.append(Step(at=steps[-1].at + WaitAction.model_validate(raw).value))
            except PydanticValidationError:
                errors.append(f"Invalid wait: {raw.get('value')}")
        else:
            number += 1
            steps[-1].actions.append((number, raw))
    return [step for step in steps if step.actions] or steps[:1], errors


@dataclass
class Run:
    """One execution of a scenario, from its first step to its last."""

    scenario: dict
    steps: list[Step]
    started_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    done: int = 0
    stopped: bool = False
    error: str | None = None  # why it ended early; kept until the GM dismisses it
    id: str = field(default_factory=lambda: str(uuid.uuid4()))
    undo: UndoRecorder = field(init=False)

    def __post_init__(self) -> None:
        self.undo = UndoRecorder(self.scenario["ship_id"], self.scenario["name"], self.id)

    @property
    def timed(self) -> bool:
        return len(self.steps) > 1 or self.steps[0].at > 0

    @property
    def waiting(self) -> bool:
        """Whether a step is still to come."""
        return self.done < len(self.steps) and self.error is None and not self.stopped

    @property
    def next_at(self) -> datetime:
        # From the start, not from the previous step, so small delays don't add up
        return self.started_at + timedelta(seconds=self.steps[self.done].at)

    def describe(self) -> RunningScenario:
        return RunningScenario(
            id=self.id,
            scenario_name=self.scenario["name"],
            started_at=self.started_at,
            next_at=self.next_at if self.waiting else None,
            steps_done=self.done,
            steps=[RunningStep(at=step.at, lines=step.lines) for step in self.steps],
            error=self.error,
        )


_runs: dict[str, Run] = {}


def add(run: Run) -> None:
    _runs[run.id] = run


def forget(run: Run) -> None:
    _runs.pop(run.id, None)


def clear() -> None:
    _runs.clear()


def _next() -> Run | None:
    return min((run for run in _runs.values() if run.waiting), key=lambda run: run.next_at, default=None)


def next_due() -> Run | None:
    """The run whose next step is the most overdue, if any is due."""
    run = _next()
    return run if run and run.next_at <= datetime.now(UTC) else None


def seconds_to_next() -> float | None:
    """How long until a step is due; None when nothing waits."""
    run = _next()
    return max(0.0, (run.next_at - datetime.now(UTC)).total_seconds()) if run else None


def is_running(ship_id: str) -> bool:
    """Whether any scenario of the ship has steps to come."""
    return any(run.waiting for run in _runs.values() if run.scenario["ship_id"] == ship_id)


def list_running(ship_id: str) -> list[RunningScenario]:
    """The ship's runs with steps to come, soonest first, then those that failed."""
    runs = [run for run in _runs.values() if run.scenario["ship_id"] == ship_id]
    waiting = sorted((run for run in runs if run.waiting), key=lambda run: run.next_at)
    return [run.describe() for run in waiting + [run for run in runs if run.error]]


def stop(run_id: str, ship_id: str) -> Run:
    """Cancel the steps still to come, or dismiss a run that failed. Finished steps stay."""
    run = _runs.get(run_id)
    if run is None or run.scenario["ship_id"] != ship_id:
        raise NotFoundError("This scenario has already ended")
    # The flag also reaches a step that is due and still waiting for the database
    run.stopped = True
    forget(run)
    return run
