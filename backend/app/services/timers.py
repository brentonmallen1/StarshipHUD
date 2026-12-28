"""
Firing timers: by hand, or when a countdown reaches zero.
"""

from datetime import UTC, datetime

import aiosqlite

from app.services.errors import ConflictError, NotFoundError
from app.services.events import emit_event
from app.services.scenario_engine import execute_scenario


async def _run_and_log(db: aiosqlite.Connection, timer: dict, *, manual: bool) -> dict:
    """Run a claimed timer's scenario, log the expiry and commit."""
    scenario_id = timer["scenario_id"]
    result = {"triggered": True, "scenario_executed": False}
    if scenario_id:
        try:
            await execute_scenario(db, scenario_id)
            result["scenario_executed"] = True
            result["scenario_id"] = scenario_id
        except Exception as e:
            result["scenario_error"] = str(e)

    # Players read this event, so it may only say what the timer itself showed them
    shows_label = timer["display_preset"] != "time_only"
    await emit_event(
        db,
        timer["ship_id"],
        "timer_expired",
        f"Timer expired: {timer['label']}" if shows_label else "Timer expired",
        severity=timer["severity"],
        data={"timer_id": timer["id"], "triggered_manually": manual},
        transmitted=bool(timer["visible"]) and not timer["gm_only"],
    )
    if "scenario_error" in result:
        await emit_event(
            db,
            timer["ship_id"],
            "timer_scenario_failed",
            f"Timer '{timer['label']}' ran out but its scenario failed: {result['scenario_error']}",
            severity="warning",
            data={"timer_id": timer["id"], "scenario_id": scenario_id},
            transmitted=False,
        )
    await db.commit()
    return result


async def trigger_timer(db: aiosqlite.Connection, timer_id: str) -> dict:
    """Fire a timer now and delete it. The DELETE is the claim, so a double click fires once."""
    cursor = await db.execute("DELETE FROM timers WHERE id = ? AND fired_at IS NULL RETURNING *", (timer_id,))
    claimed = await cursor.fetchall()
    if not claimed:
        await db.rollback()
        cursor = await db.execute("SELECT 1 FROM timers WHERE id = ?", (timer_id,))
        if await cursor.fetchone():
            raise ConflictError("Timer has already gone off; reset it to use it again")
        raise NotFoundError("Timer not found")
    return await _run_and_log(db, dict(claimed[0]), manual=True)


async def fire_due_timer(db: aiosqlite.Connection, timer_id: str) -> bool:
    """
    Fire a countdown that reached zero; False if it was paused, reset or fired meanwhile.

    The timer is kept (marked fired) so the GM can still see it and reset it.
    """
    now = datetime.now(UTC).isoformat()
    cursor = await db.execute(
        """
        UPDATE timers SET fired_at = ?, updated_at = ?
        WHERE id = ? AND fired_at IS NULL AND paused_at IS NULL
          AND julianday(end_time) <= julianday(?)
        RETURNING *
        """,
        (now, now, timer_id, now),
    )
    claimed = await cursor.fetchall()
    if not claimed:
        await db.rollback()
        return False
    await _run_and_log(db, dict(claimed[0]), manual=False)
    return True
