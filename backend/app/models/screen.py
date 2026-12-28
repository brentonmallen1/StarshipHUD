"""Player screens that are open now (kept in memory, see services/screens.py)."""

from pydantic import BaseModel, Field


class ScreenReport(BaseModel):
    """What a player's screen says about itself."""

    name: str | None = Field(default=None, max_length=40)
    panel_slug: str | None = Field(default=None, max_length=200)


class OpenScreen(BaseModel):
    """One line of the GM's list. No panel means the player is still choosing."""

    id: str
    name: str | None
    panel_name: str | None
