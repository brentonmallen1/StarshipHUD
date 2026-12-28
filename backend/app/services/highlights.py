"""
Highlights of a session: counts for the cards that players see after it.

Every number is counted from log entries that players could read, so a card can't give away
something the GM kept back. They are counted when the session ends and stored with it,
because old log entries are removed later. Systems and weapons are counted by the name that the
entry holds, never by id: a system may be deleted, and an imported ship has new ids.
"""

from collections import Counter
from collections.abc import Iterable
from datetime import datetime

from app.models.base import Posture, SystemStatus
from app.models.game_session import ClosestCall, Highlights
from app.services.system_states import STATUS_ORDER
from app.utils import safe_json_loads


def count(session: dict, events: Iterable[dict]) -> Highlights:
    """The highlights of an ended session, from its log (oldest first)."""
    seen = [{**e, "data": safe_json_loads(e["data"], default={}) or {}} for e in events if e["transmitted"]]
    shots: Counter[str] = Counter()
    damage: Counter[str] = Counter()
    tasks: Counter[str] = Counter()
    closest: ClosestCall | None = None

    for event in seen:
        data = event["data"]
        if event["type"] == "weapon_fired" and data.get("asset_name"):
            shots[data["asset_name"]] += 1
        elif event["type"] == "task_completed" and data.get("status") == "succeeded" and data.get("station"):
            tasks[data["station"]] += 1
        elif event["type"] == "status_change" and data.get("system_name") and (
            change := _worse_status(data)
        ):
            name = data["system_name"]
            damage[name] += 1
            # A system that was destroyed is a loss, not a close call
            if change != SystemStatus.DESTROYED:
                closest = worst([closest, ClosestCall(system=name, status=change)])

    return Highlights(
        shots_by_weapon=dict(shots),
        damage_by_system=dict(damage),
        tasks_by_station=dict(tasks),
        closest_call=closest,
        longest_red_alert=_longest_red_alert(session, seen),
    )


def combine(sessions: Iterable[Highlights]) -> Highlights:
    """The highlights of several sessions, oldest first, as one."""
    total = Highlights()
    for one in sessions:
        total = Highlights(
            shots_by_weapon=dict(Counter(total.shots_by_weapon) + Counter(one.shots_by_weapon)),
            damage_by_system=dict(Counter(total.damage_by_system) + Counter(one.damage_by_system)),
            tasks_by_station=dict(Counter(total.tasks_by_station) + Counter(one.tasks_by_station)),
            closest_call=worst([total.closest_call, one.closest_call]),
            longest_red_alert=max(total.longest_red_alert, one.longest_red_alert),
        )
    return total


def worst(calls: list[ClosestCall | None]) -> ClosestCall | None:
    """The call with the worst status. Of equals the first one, which was the bigger surprise."""
    return min((c for c in calls if c), key=lambda c: STATUS_ORDER.index(c.status), default=None)


def _worse_status(data: dict) -> SystemStatus | None:
    """The new status if the change was damage. Switching a system off or on isn't."""
    change = (data.get("changes") or {}).get("status") or {}
    try:
        before, after = SystemStatus(change.get("from")), SystemStatus(change.get("to"))
    except ValueError:
        return None
    if SystemStatus.OFFLINE in (before, after) or STATUS_ORDER.index(after) >= STATUS_ORDER.index(before):
        return None
    return after


def _longest_red_alert(session: dict, events: list[dict]) -> int:
    """Seconds of the longest unbroken red alert inside the session."""
    changes = [(e["created_at"], e["data"].get("posture")) for e in events if e["type"] == "posture_change"]
    # The ship may have been on red alert already. An alert that began earlier counts from the start
    changes.insert(0, (session["started_at"], session["posture_at_start"]))
    changes.append((session["ended_at"], None))
    longest, red_since = 0.0, None
    for at, posture in changes:
        if posture == Posture.RED:
            red_since = red_since or at
        elif red_since:
            length = datetime.fromisoformat(at) - datetime.fromisoformat(red_since)
            longest, red_since = max(longest, length.total_seconds()), None
    return round(longest)
