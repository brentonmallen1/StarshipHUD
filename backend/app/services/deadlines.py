"""
Fires countdown timers, expires tasks when their time runs out, and runs the timed steps
of scenarios.

One loop in the server does this, so a deadline takes effect whether or not a GM
screen is open, and once however many screens are.
"""

import asyncio
import logging
from datetime import UTC, datetime

import aiosqlite

from app import database
from app.services.errors import ConflictError, NotFoundError
from app.services.live import broker
from app.services.scenario_engine import run_due_steps
from app.services.scenario_timeline import seconds_to_next
from app.services.tasks import finish_task
from app.services.timers import fire_due_timer

logger = logging.getLogger(__name__)

CHECK_INTERVAL_SECONDS = 1.0


async def run_due(db: aiosqlite.Connection, since: datetime) -> int:
    """
    Fire everything whose deadline has passed; returns how many items changed.

    ``since`` is when the server started. A deadline that passed while it was off
    never changes the ship by itself, because nobody was at the table: such a timer
    waits for the GM to trigger it, and such a task closes without consequences.
    """
    now = datetime.now(UTC).isoformat()
    # Reads first: this runs every second and must not take the write lock when idle
    cursor = await db.execute(
        """
        SELECT id FROM timers
        WHERE direction = 'countdown' AND fired_at IS NULL AND paused_at IS NULL
          AND (auto_trigger = 1 OR scenario_id IS NULL)
          AND julianday(end_time) > julianday(?) AND julianday(end_time) <= julianday(?)
        """,
        (since.isoformat(), now),
    )
    timer_ids = [row["id"] for row in await cursor.fetchall()]
    cursor = await db.execute(
        """
        SELECT id, julianday(expires_at) > julianday(?) AS server_was_on FROM tasks
        WHERE status IN ('pending', 'active') AND visible = 1 AND julianday(expires_at) <= julianday(?)
        """,
        (since.isoformat(), now),
    )
    tasks = await cursor.fetchall()

    changed = 0
    for timer_id in timer_ids:
        changed += await fire_due_timer(db, timer_id)
    for task in tasks:
        try:
            await finish_task(db, task["id"], "expired", apply_outcomes=bool(task["server_was_on"]))
            changed += 1
        except (ConflictError, NotFoundError):
            pass  # A player finished it, or the GM deleted it, since the SELECT
    return changed


async def deadline_loop(interval: float = CHECK_INTERVAL_SECONDS) -> None:
    """Run whatever comes due until cancelled."""
    since = datetime.now(UTC)
    async with aiosqlite.connect(database.DB_PATH) as db:
        await database.configure_connection(db)
        while True:
            try:
                # Steps first: they are timed to the moment, the rest to the second
                if await run_due_steps(db) + await run_due(db, since):
                    broker.notify()
            except Exception:
                # A failed pass must not end the loop: every later deadline depends on it
                logger.exception("Checking timers, tasks and scenario steps failed; retrying")
                await db.rollback()
            # A wait lasts at least a second, so a scenario that starts during this sleep
            # is always seen before its next step is due
            next_step = seconds_to_next()
            await asyncio.sleep(interval if next_step is None else min(interval, next_step))
