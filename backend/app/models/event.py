"""
Event models.
"""

from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field

from .base import BaseSchema, EventSeverity, UpdateSchema


class EventBase(BaseModel):
    """Base event fields."""

    type: str
    severity: EventSeverity = EventSeverity.INFO
    message: str
    data: dict[str, Any] = Field(default_factory=dict)
    source: str = "system"


class EventCreate(EventBase):
    """Schema for creating an event."""

    ship_id: str
    transmitted: bool = True  # Default to True for backward compatibility


class EventUpdate(UpdateSchema, table="events"):
    """Schema for updating an event."""

    type: str | None = None
    severity: EventSeverity | None = None
    message: str | None = None
    data: dict[str, Any] | None = None
    transmitted: bool | None = None
    source: str | None = None


class DecryptionAttempt(BaseModel):
    """The result of one decryption minigame."""

    success: bool


class Event(EventBase, BaseSchema):
    """Full event schema."""

    id: str
    ship_id: str
    transmitted: bool = True
    transmitted_at: datetime | None = None  # Set when the GM shows an entry that was written earlier
    created_at: datetime


class EventFilter(BaseModel):
    """Filter parameters for querying events."""

    types: list[str] | None = None
    severity: list[EventSeverity] | None = None
    transmitted: bool | None = None
    limit: int = 50
    since: datetime | None = None
