"""
Session models. A session is one evening of play, not a login.
"""

from datetime import datetime

from pydantic import BaseModel

from .base import BaseSchema, UpdateSchema


class GameSessionCreate(BaseModel):
    """Starts a session."""

    ship_id: str
    title: str | None = None


class GameSessionUpdate(UpdateSchema, table="game_sessions"):
    """Schema for updating a session."""

    title: str | None = None
    recap: str | None = None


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
    created_at: datetime
    updated_at: datetime
