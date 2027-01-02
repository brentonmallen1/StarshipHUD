"""
Turn order models: who acts when, and whose turn it is.
"""

from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

from .contact import ThreatLevel


class TurnEntryCreate(BaseModel):
    """Someone to add. The name is a copy: crew, a contact, or whatever the GM types."""

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    side: ThreatLevel = ThreatLevel.UNKNOWN
    hidden: bool = False


class TurnEntriesCreate(BaseModel):
    """One or more to add to the end of the order."""

    entries: list[TurnEntryCreate] = Field(min_length=1, max_length=100)


class TurnEntryUpdate(BaseModel):
    """Show an entry to players, or hide it from them."""

    hidden: bool


class TurnEntry(TurnEntryCreate):
    """An entry as shown; ``acted`` means its turn in this round is over."""

    id: str
    acted: bool


class TurnModeUpdate(BaseModel):
    """Turn mode on or off. Players see the order only while it is on."""

    active: bool


class TurnPosition(BaseModel):
    """The turn the GM saw when they pressed the button, so that a double click moves one turn."""

    current_id: str
    round: int


class TurnOrderReorder(BaseModel):
    """Every entry's ID, in the new order."""

    entry_ids: list[str]


class TurnOrder(BaseModel):
    """A ship's turn order. For players, ``current_id`` is null while someone hidden acts."""

    active: bool
    round: int
    current_id: str | None
    entries: list[TurnEntry]
