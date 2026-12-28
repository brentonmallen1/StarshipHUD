"""
Tasks API endpoints.
"""

import json
import uuid
from datetime import UTC, datetime, timedelta

import aiosqlite
from fastapi import APIRouter, Depends, HTTPException, Query

from app.config import settings
from app.database import get_db
from app.models.task import TaskCreate, TaskUpdate
from app.services.authz import Authz, AuthzDep
from app.services.events import emit_event
from app.services.tasks import finish_task
from app.utils import safe_json_loads

router = APIRouter()


def parse_task(row: aiosqlite.Row, authz: Authz) -> dict:
    """Parse task row, converting JSON fields. Players don't see what success or failure will do."""
    result = dict(row)
    result["on_success"] = safe_json_loads(result["on_success"], default=[], field_name="on_success")
    result["on_failure"] = safe_json_loads(result["on_failure"], default=[], field_name="on_failure")
    result["on_expire"] = safe_json_loads(result["on_expire"], default=[], field_name="on_expire")
    result["visible"] = bool(result.get("visible", 1))
    if authz.is_player:
        result.update(on_success=[], on_failure=[], on_expire=[])
    return result


@router.get("")
async def list_tasks(
    authz: AuthzDep,
    ship_id: str | None = Query(None),
    station: str | None = Query(None),
    status: str | None = Query(None),
    visible: bool | None = Query(None),
    db: aiosqlite.Connection = Depends(get_db),
):
    """List tasks, optionally filtered. Players only see visible tasks."""
    if authz.is_player:
        visible = True
    query = "SELECT * FROM tasks WHERE 1=1"
    params = []

    if ship_id:
        query += " AND ship_id = ?"
        params.append(ship_id)
    if station:
        query += " AND station = ?"
        params.append(station)
    if status:
        query += " AND status = ?"
        params.append(status)
    if visible is not None:
        query += " AND visible = ?"
        params.append(1 if visible else 0)

    query += " ORDER BY created_at DESC"

    cursor = await db.execute(query, params)
    rows = await cursor.fetchall()
    return [parse_task(row, authz) for row in rows]


@router.get("/{task_id}")
async def get_task(task_id: str, authz: AuthzDep, db: aiosqlite.Connection = Depends(get_db)):
    """Get a task by ID."""
    cursor = await db.execute("SELECT * FROM tasks WHERE id = ?", (task_id,))
    row = await cursor.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Task not found")
    return parse_task(row, authz)


@router.post("")
async def create_task(
    task: TaskCreate,
    authz: AuthzDep,
    db: aiosqlite.Connection = Depends(get_db),
):
    """Create a new task."""
    task_id = str(uuid.uuid4())
    now = datetime.now(UTC).isoformat()

    # Calculate expiration if time limit provided
    expires_at = None
    if task.time_limit:
        expires_at = (datetime.now(UTC) + timedelta(seconds=task.time_limit)).isoformat()

    await db.execute(
        """
        INSERT INTO tasks (id, ship_id, incident_id, title, description, station, time_limit, expires_at,
                          on_success, on_failure, on_expire, visible, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            task_id,
            task.ship_id,
            task.incident_id,
            task.title,
            task.description,
            task.station,
            task.time_limit,
            expires_at,
            json.dumps(task.on_success),
            json.dumps(task.on_failure),
            json.dumps(task.on_expire),
            1 if task.visible else 0,
            now,
        ),
    )
    # Emit task created event only for visible tasks (not drafts)
    if task.visible:
        await emit_event(
            db,
            task.ship_id,
            "task_created",
            f"New task: {task.title}",
            data={"task_id": task_id, "station": task.station},
        )
    await db.commit()

    cursor = await db.execute("SELECT * FROM tasks WHERE id = ?", (task_id,))
    return parse_task(await cursor.fetchone(), authz)


@router.patch("/{task_id}")
async def update_task(
    task_id: str,
    task: TaskUpdate,
    authz: AuthzDep,
    db: aiosqlite.Connection = Depends(get_db),
):
    """Update a task."""
    cursor = await db.execute("SELECT * FROM tasks WHERE id = ?", (task_id,))
    current = await cursor.fetchone()
    if not current:
        raise HTTPException(status_code=404, detail="Task not found")

    updates = []
    values = []
    now = datetime.now(UTC).isoformat()
    update_data = task.model_dump(exclude_unset=True)

    if "status" in update_data:
        updates.append("status = ?")
        values.append(update_data["status"])

        if update_data["status"] == "active" and not current["started_at"]:
            updates.append("started_at = ?")
            values.append(now)
        if update_data["status"] in ["succeeded", "failed", "expired"]:
            updates.append("completed_at = ?")
            values.append(now)

    if "claimed_by" in update_data:
        updates.append("claimed_by = ?")
        values.append(update_data["claimed_by"])

    if "title" in update_data:
        updates.append("title = ?")
        values.append(update_data["title"])

    if "description" in update_data:
        updates.append("description = ?")
        values.append(update_data["description"])

    if "station" in update_data:
        updates.append("station = ?")
        values.append(update_data["station"])

    if "time_limit" in update_data:
        updates.append("time_limit = ?")
        values.append(update_data["time_limit"])
        updates.append("expires_at = ?")
        limit = update_data["time_limit"]
        values.append((datetime.now(UTC) + timedelta(seconds=limit)).isoformat() if limit else None)

    # Track if task is becoming visible for the first time
    becoming_visible = (
        "visible" in update_data
        and update_data["visible"]
        and not current["visible"]
    )

    if "visible" in update_data:
        updates.append("visible = ?")
        values.append(1 if update_data["visible"] else 0)

    # A draft's clock starts when the crew can see it, not when the GM wrote it
    if becoming_visible and current["time_limit"] and "time_limit" not in update_data:
        updates.append("expires_at = ?")
        values.append((datetime.now(UTC) + timedelta(seconds=current["time_limit"])).isoformat())

    if updates:
        values.append(task_id)
        await db.execute(f"UPDATE tasks SET {', '.join(updates)} WHERE id = ?", values)

    # Emit task created event when a draft task becomes visible
    if becoming_visible:
        await emit_event(
            db,
            current["ship_id"],
            "task_created",
            f"New task: {current['title']}",
            data={"task_id": task_id, "station": current["station"]},
        )
    await db.commit()

    cursor = await db.execute("SELECT * FROM tasks WHERE id = ?", (task_id,))
    return parse_task(await cursor.fetchone(), authz)


async def _claimant_name(db: aiosqlite.Connection, user: dict, ship_id: str) -> str:
    """Who is claiming: the user's character on this ship, else their own display name."""
    cursor = await db.execute("SELECT name FROM crew WHERE user_id = ? AND ship_id = ?", (user["user_id"], ship_id))
    character = await cursor.fetchone()
    return character["name"] if character else user["display_name"]


@router.post("/{task_id}/claim")
async def claim_task(
    task_id: str,
    authz: AuthzDep,
    claimed_by: str = Query("Crew"),
    db: aiosqlite.Connection = Depends(get_db),
):
    """Claim a task. ``claimed_by`` is only used without logins; otherwise the user is known."""
    cursor = await db.execute("SELECT * FROM tasks WHERE id = ?", (task_id,))
    task = await cursor.fetchone()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    if settings.auth_enabled:
        claimed_by = await _claimant_name(db, authz.user, task["ship_id"])

    # The status check is part of the UPDATE so two simultaneous claims can't both win
    cursor = await db.execute(
        "UPDATE tasks SET claimed_by = ?, status = 'active', started_at = ? WHERE id = ? AND status = 'pending'",
        (claimed_by, datetime.now(UTC).isoformat(), task_id),
    )
    await db.commit()
    if cursor.rowcount == 0:
        raise HTTPException(status_code=400, detail="Task is not pending")

    cursor = await db.execute("SELECT * FROM tasks WHERE id = ?", (task_id,))
    return parse_task(await cursor.fetchone(), authz)


@router.post("/{task_id}/complete")
async def complete_task(
    task_id: str,
    status: str,
    authz: AuthzDep,
    db: aiosqlite.Connection = Depends(get_db),
):
    """Complete a task (succeeded or failed)."""
    if status not in ["succeeded", "failed"]:
        raise HTTPException(status_code=400, detail="Invalid completion status")

    return parse_task(await finish_task(db, task_id, status), authz)


@router.delete("/{task_id}")
async def delete_task(task_id: str, db: aiosqlite.Connection = Depends(get_db)):
    """Delete a task."""
    cursor = await db.execute("SELECT * FROM tasks WHERE id = ?", (task_id,))
    if not await cursor.fetchone():
        raise HTTPException(status_code=404, detail="Task not found")

    await db.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
    await db.commit()
    return {"deleted": True}
