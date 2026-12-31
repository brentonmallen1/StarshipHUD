"""
Create a ship, blank or from a starter.

A starter is an unpacked ship export in ``app/starters/<name>/``. It comes in through the
normal import, so there is no second way to build a ship that has to be kept up to date.
"""

import base64
import io
import json
import re
import zipfile
from datetime import UTC, datetime, timedelta
from functools import cache
from pathlib import Path
from typing import Any

import aiosqlite

from app.models.base import Posture
from app.models.ship import ShipCreate, Starter, StarterInfo
from app.services.errors import ConflictError
from app.services.posture import ROE_PRESETS
from app.services.ship_transfer import generate_id, import_ship_from_zip

STARTERS_DIR = Path(__file__).parent.parent / "starters"
_TIMESTAMP = re.compile(r"\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?(?:\+00:00|Z)?")


async def create_ship(db: aiosqlite.Connection, ship: ShipCreate) -> str:
    """Create a ship and return its ID. A starter needs a name that no other ship has."""
    if ship.starter is None:
        return await _create_blank(db, ship)
    # Only what the GM filled in replaces the starter's own values
    chosen = ship.model_dump(mode="json", exclude_unset=True, exclude={"name", "starter"})
    result = await import_ship_from_zip(db, _pack(ship.starter, chosen), new_name=ship.name)
    if "conflict" in result:
        raise ConflictError(f'A ship named "{ship.name}" already exists. Choose another name.')
    return result["ship"]["id"]


@cache
def list_starters() -> list[StarterInfo]:
    """What a GM sees of each starter before choosing one. The files never change while the app runs."""
    return [_describe(starter) for starter in Starter]


def _describe(starter: Starter) -> StarterInfo:
    folder = STARTERS_DIR / starter
    data = json.loads((folder / "ship.json").read_text())
    ship = data["ships"][0]
    layers = sorted(data["holomap_layers"], key=lambda layer: layer["sort_order"])
    return StarterInfo(
        id=starter,
        name=ship["name"],
        ship_class=ship["ship_class"],
        registry=ship["registry"],
        description=ship["description"],
        consoles=[
            panel["name"]
            for panel in sorted(data["panels"], key=lambda panel: panel["sort_order"])
            if "player" in json.loads(panel["role_visibility"])
        ],
        decks=[_data_url(folder, layer["image_url"]) for layer in layers if layer["visible"]],
        hidden_decks=[layer["name"] for layer in layers if not layer["visible"]],
    )


def _data_url(folder: Path, upload_url: str) -> str:
    """The deck plan itself, because a starter's files are served only once a ship uses them."""
    svg = (folder / "assets" / upload_url.removeprefix("/uploads/")).read_bytes()
    return "data:image/svg+xml;base64," + base64.b64encode(svg).decode()


def _pack(starter: Starter, chosen: dict[str, Any]) -> bytes:
    """The starter as an export made just now, so its log and timers don't start out months old."""
    folder = STARTERS_DIR / starter
    now = datetime.now(UTC)
    manifest = json.loads((folder / "manifest.json").read_text())
    age = now - datetime.fromisoformat(manifest["export_date"])
    manifest["export_date"] = now.isoformat()
    data = json.loads(_TIMESTAMP.sub(lambda m: _shift(m[0], age), (folder / "ship.json").read_text()))
    if "attributes" in chosen:
        chosen["attributes"] = json.dumps(chosen["attributes"])
    data["ships"][0].update(chosen)
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("manifest.json", json.dumps(manifest))
        archive.writestr("ship.json", json.dumps(data))
        for path in (folder / "assets").rglob("*.svg"):
            archive.write(path, path.relative_to(folder))
    return buffer.getvalue()


def _shift(timestamp: str, age: timedelta) -> str:
    moment = datetime.fromisoformat(timestamp)
    return ((moment if moment.tzinfo else moment.replace(tzinfo=UTC)) + age).isoformat()


async def _create_blank(db: aiosqlite.Connection, ship: ShipCreate) -> str:
    ship_id = generate_id(5)
    now = datetime.now(UTC).isoformat()
    await db.execute(
        """
        INSERT INTO ships
            (id, name, ship_class, registry, description, attributes, theme_preset, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            ship_id,
            ship.name,
            ship.ship_class,
            ship.registry,
            ship.description,
            json.dumps(ship.attributes),
            ship.theme_preset,
            now,
            now,
        ),
    )
    # Every ship has one row in each of these
    await db.execute(
        """
        INSERT INTO posture_state (ship_id, posture, posture_set_at, posture_set_by, roe, updated_at)
        VALUES (?, ?, ?, 'system', ?, ?)
        """,
        (ship_id, Posture.GREEN, now, json.dumps(ROE_PRESETS[Posture.GREEN]), now),
    )
    await db.execute(
        "INSERT INTO glitch_state (ship_id, intensity, panel_overrides, updated_at) VALUES (?, 0, '{}', ?)",
        (ship_id, now),
    )
    await db.commit()
    return ship_id
