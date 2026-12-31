"""
Session models. A session is one evening of play, not a login.
"""

from datetime import datetime

from pydantic import BaseModel, Field

from .base import BaseSchema, SystemStatus, UpdateSchema


class GameSessionCreate(BaseModel):
    """Starts a session."""

    ship_id: str
    title: str | None = None


class GameSessionUpdate(UpdateSchema, table="game_sessions"):
    """Schema for updating a session."""

    title: str | None = None
    recap: str | None = None


class ClosestCall(BaseModel):
    """The worst status that a system reached without being destroyed."""

    system: str
    status: SystemStatus


class Highlights(BaseModel):
    """Counts for the cards after a session, only from what players could see."""

    shots_by_weapon: dict[str, int] = Field(default_factory=dict)
    # How often each system got worse. Repairs don't lower it
    damage_by_system: dict[str, int] = Field(default_factory=dict)
    tasks_by_station: dict[str, int] = Field(default_factory=dict)
    closest_call: ClosestCall | None = None
    longest_red_alert: int = 0  # Seconds


class GameSession(BaseSchema):
    """Full session schema."""

    id: str
    ship_id: str
    number: int
    title: str | None
    started_at: datetime
    ended_at: datetime | None
    recap: str
    shared_at: datetime | None  # Players see the session from then on
    highlights: Highlights | None  # Counted when the session ends
    created_at: datetime
    updated_at: datetime
