"""
Ship models.
"""

from datetime import datetime
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field

from .base import BaseSchema, ThemePreset, UpdateSchema


class Starter(StrEnum):
    """A ready-made ship to start from; each is a folder in ``app/starters/``."""

    EXPLORER = "explorer"
    FREIGHTER = "freighter"
    CORVETTE = "corvette"


class StarterInfo(BaseModel):
    """What a GM sees of a starter before creating the ship."""

    id: Starter
    name: str
    ship_class: str
    registry: str
    description: str
    consoles: list[str]
    decks: list[str]  # data URLs, bow at the top
    hidden_decks: list[str]


class ShipBase(BaseModel):
    """Base ship fields."""

    name: str = Field(min_length=1)
    ship_class: str | None = None
    registry: str | None = None
    description: str | None = None
    attributes: dict[str, Any] = Field(default_factory=dict)
    theme_preset: ThemePreset = ThemePreset.BASELINE


class ShipCreate(ShipBase):
    """Schema for creating a ship."""

    starter: Starter | None = None  # None creates a blank ship


class ShipUpdate(UpdateSchema, table="ships"):
    """Schema for updating a ship."""

    name: str | None = None
    ship_class: str | None = None
    registry: str | None = None
    description: str | None = None
    attributes: dict[str, Any] | None = None
    theme_preset: ThemePreset | None = None


class Ship(ShipBase, BaseSchema):
    """Full ship schema."""

    id: str
    created_at: datetime
    updated_at: datetime
