"""
Highlights of a session: a few counts that the campaign log shows under its recap.

Every number is counted from log entries that players could read, so they can't give away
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
    closest: ClosestCall | None = None

    for event in seen:
        data = event["data"]
        if event["type"] == "weapon_fired" and data.get("asset_name"):
            shots[data["asset_name"]] += 1
        elif event["type"] == "status_change" and data.get("system_name") and (
            change := _worse_status(data)
        ):
            # A system that was destroyed is a loss, not a close call. Of two equal calls the
            # first one stays, which was the bigger surprise
            if change != SystemStatus.DESTROYED and (
                closest is None or STATUS_ORDER.index(change) < STATUS_ORDER.index(closest.status)
            ):
                closest = ClosestCall(system=data["system_name"], status=change)

    return Highlights(
        shots_by_weapon=dict(shots),
        closest_call=closest,
        longest_red_alert=_longest_red_alert(session, seen),
    )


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
