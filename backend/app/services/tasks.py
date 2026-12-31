"""
Task outcomes: what happens when a task succeeds, fails or runs out of time.
"""

import logging
from datetime import UTC, datetime
from typing import Literal

import aiosqlite

from app.services.errors import ConflictError, NotFoundError
from app.services.events import emit_event
from app.services.system_states import apply_system_state_update
from app.utils import safe_json_loads

logger = logging.getLogger(__name__)

OUTCOME_FIELDS = {"succeeded": "on_success", "failed": "on_failure", "expired": "on_expire"}


async def _apply_outcomes(db: aiosqlite.Connection, task: dict, outcome_field: str) -> None:
    outcomes = safe_json_loads(task[outcome_field], default=[], field_name=outcome_field)
    for outcome in outcomes:
        try:
            action_type = outcome.get("type")
            target = outcome.get("target")
            data = outcome.get("data", {})

            if action_type in ("set_status", "set_value") and target:
                # Same path as PATCH /system-states: custom thresholds, clamping, events
                field = "status" if action_type == "set_status" else "value"
                await apply_system_state_update(db, target, {field: outcome.get("value")}, ship_id=task["ship_id"])
            elif action_type == "emit_event":
                await emit_event(
                    db,
                    task["ship_id"],
                    data.get("type", "task_outcome"),
                    data.get("message", f"Task outcome: {task['title']}"),
                    severity=data.get("severity", "info"),
                    data=data,
                )
        except Exception:
            # One bad outcome must not stop the task from finishing
            logger.exception("Task %s: outcome could not be applied: %s", task["id"], outcome)


async def finish_task(
    db: aiosqlite.Connection,
    task_id: str,
    status: Literal["succeeded", "failed", "expired"],
    *,
    apply_outcomes: bool = True,
) -> dict:
    """
    Close an open task and apply the matching consequences, exactly once.

    The UPDATE is the claim: only the caller that moves the task out of an open
    state goes on to apply consequences, so a double click or a player finishing
    a task as it expires can't apply them twice.
    """
    cursor = await db.execute(
        "UPDATE tasks SET status = ?, completed_at = ? WHERE id = ? AND status IN ('pending', 'active') RETURNING *",
        (status, datetime.now(UTC).isoformat(), task_id),
    )
    claimed = await cursor.fetchall()
    if not claimed:
        await db.rollback()
        cursor = await db.execute("SELECT status FROM tasks WHERE id = ?", (task_id,))
        row = await cursor.fetchone()
        if not row:
            raise NotFoundError("Task not found")
        raise ConflictError(f"Task is already {row['status']}")

    task = dict(claimed[0])
    message = f"Task {status}: {task['title']}"
    if apply_outcomes:
        await _apply_outcomes(db, task, OUTCOME_FIELDS[status])
    else:
        message += " (while the server was off; consequences not applied)"
    await emit_event(
        db,
        task["ship_id"],
        "task_completed",
        message,
        severity="info" if status == "succeeded" else "warning",
        data={"task_id": task_id, "status": status, "station": task["station"]},
        transmitted=apply_outcomes,
    )
    await db.commit()
    return task
