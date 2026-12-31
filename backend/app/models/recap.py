"""
Models for drafting recaps with a language model: the admin's settings, and the record of every request.
"""

from datetime import datetime
from typing import Annotated
from urllib.parse import urlsplit

from pydantic import AfterValidator, BaseModel

from .base import BaseSchema, UpdateSchema


def _service_address(value: str | None) -> str | None:
    if not value:
        return None
    parts = urlsplit(value.strip())
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ValueError("Address must start with http:// or https:// and name a server")
    _ = parts.port  # Raises the ValueError for a port that is no number
    if parts.username or parts.password or parts.query or parts.fragment:
        # The address is shown in the request log, so a secret must not be part of it
        raise ValueError("Address must not contain a login, a query or a fragment. Put a key in the key field")
    return value.strip().rstrip("/")


def _header_safe(value: str | None) -> str | None:
    key = (value or "").strip()
    if not key.isascii() or not key.isprintable():
        # The HTTP library refuses to send it, and quotes it in an error that would be recorded
        raise ValueError("Key must be one line of plain characters")
    return key or None


class RecapSettingsUpdate(UpdateSchema, table="recap_settings"):
    """Schema for updating the settings. A null prompt restores the default one."""

    base_url: Annotated[str | None, AfterValidator(_service_address)] = None
    model: str | None = None
    api_key: Annotated[str | None, AfterValidator(_header_safe)] = None
    system_prompt: str | None = None
    recap_prompt: str | None = None
    use_player_log: bool | None = None
    use_gm_events: bool | None = None
    use_crew_notes: bool | None = None
    use_shared_notes: bool | None = None


class RecapSettings(BaseSchema):
    """The settings as admins see them. The key itself is never sent back, only whether there is one."""

    base_url: str | None
    model: str | None
    has_key: bool
    system_prompt: str
    recap_prompt: str
    default_system_prompt: str
    default_recap_prompt: str
    use_player_log: bool
    use_gm_events: bool
    use_crew_notes: bool
    use_shared_notes: bool


class Message(BaseModel):
    """One message of a request."""

    role: str
    content: str


class RecapPreview(BaseModel):
    """What a draft would send, and where to."""

    address: str
    model: str
    messages: list[Message]


class RecapRequest(BaseSchema):
    """A request that was made. Never holds the key."""

    id: str
    ship_id: str | None
    session_id: str | None
    ship_name: str | None
    session_number: int | None
    requested_by: str | None
    address: str
    model: str
    sent: list[Message]
    received: str | None
    error: str | None
    created_at: datetime
    finished_at: datetime | None
