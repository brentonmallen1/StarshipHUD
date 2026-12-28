"""
Crew member models.
"""

from datetime import datetime
from enum import StrEnum

from pydantic import BaseModel, Field

from .base import BaseSchema, UpdateSchema


class CrewStatus(StrEnum):
    """Duty-focused status enum for crew members."""

    FIT_FOR_DUTY = "fit_for_duty"
    LIGHT_DUTY = "light_duty"
    INCAPACITATED = "incapacitated"
    CRITICAL = "critical"
    DECEASED = "deceased"
    ON_LEAVE = "on_leave"
    MISSING = "missing"


class CrewBase(BaseModel):
    """Base crew member fields."""

    name: str = Field(min_length=1)
    role: str | None = None
    status: CrewStatus = CrewStatus.FIT_FOR_DUTY
    player_name: str | None = None
    user_id: str | None = None
    default_panel_id: str | None = None
    is_npc: bool = True
    notes: str | None = None
    in_recap: bool = True  # False keeps their entries from a recap draft. Text that a GM typed may still name them
    condition_tags: list[str] = Field(default_factory=list)


class CrewCreate(CrewBase):
    """Schema for creating a crew member."""

    id: str | None = None  # Allow custom ID for seed data
    ship_id: str


class CrewUpdate(UpdateSchema, table="crew"):
    """Schema for updating a crew member."""

    name: str | None = None
    role: str | None = None
    status: CrewStatus | None = None
    player_name: str | None = None
    user_id: str | None = None
    default_panel_id: str | None = None
    is_npc: bool | None = None
    notes: str | None = None
    in_recap: bool | None = None
    condition_tags: list[str] | None = None


class Crew(CrewBase, BaseSchema):
    """Full crew member schema."""

    id: str
    ship_id: str
    created_at: datetime
    updated_at: datetime
