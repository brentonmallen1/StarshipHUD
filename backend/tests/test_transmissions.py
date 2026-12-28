"""Tests for encrypted transmissions: redaction and decryption attempts."""

import json
import sqlite3

import aiosqlite
import pytest

from app.database import SCHEMA
from app.services import transmissions
from app.services.transmissions import record_decryption, redact

LONG = "Meet me at the old refinery. Bring the reactor codes and come without your escort."


async def _send(client, ship_id, **data):
    payload = {"text": LONG, "encrypted": True, "difficulty": "hard", **data}
    resp = await client.post(
        "/api/events", json={"ship_id": ship_id, "type": "transmission_received", "message": "Incoming", "data": payload}
    )
    return resp.json()["id"]


async def _attempt(client, event_id, success):
    return await client.post(f"/api/events/{event_id}/decryption", json={"success": success})


@pytest.mark.parametrize("difficulty", ["medium", "hard"])
def test_redact_hides_every_letter_but_keeps_the_layout(difficulty):
    hidden = redact(LONG, difficulty)
    assert hidden.startswith("████ ██ ██ ███ ███ ████████. █████")
    assert not any(ch.isalnum() for ch in hidden)
    assert len(hidden) == len(LONG)


def test_redact_easy_keeps_only_the_fragment_openings():
    # 15 words make five fragments of three; each shows its first 12 characters
    assert redact(LONG, "easy") == (
        "Meet me at the old refi████. Bring the re█████ codes and co██ without your ██████."
    )


async def test_failures_count_up_to_a_lock(client, ship):
    event_id = await _send(client, ship["id"])
    first = (await _attempt(client, event_id, False)).json()["data"]
    assert (first["decryption_attempts"], first["decryption_locked"]) == (1, False)
    assert first["decryption_cooldown_until"]
    second = (await _attempt(client, event_id, False)).json()["data"]
    assert (second["decryption_attempts"], second["decryption_locked"]) == (2, True)
    assert second["decryption_cooldown_until"] is None

    resp = await _attempt(client, event_id, True)
    assert resp.status_code == 409
    assert not (await client.get(f"/api/events/{event_id}")).json()["data"].get("decrypted")


async def test_a_late_failure_does_not_undo_a_success(client, ship):
    event_id = await _send(client, ship["id"])
    await _attempt(client, event_id, True)
    data = (await _attempt(client, event_id, False)).json()["data"]
    assert data["decrypted"] is True
    assert "decryption_attempts" not in data


async def test_only_encrypted_transmissions_can_be_decrypted(client, ship):
    assert (await _attempt(client, await _send(client, ship["id"], encrypted=False), True)).status_code == 422
    assert (await _attempt(client, "missing", True)).status_code == 404


@pytest.mark.parametrize("success", [True, False])
async def test_attempts_at_the_same_moment_both_count(tmp_path, monkeypatch, success):
    # Given a message, and another player's attempt that lands after this one has read it
    path = tmp_path / "race.db"
    encrypted = {"text": LONG, "encrypted": True, "difficulty": "easy"}
    theirs = [{**encrypted, "decrypted": True} if success else {**encrypted, "decryption_attempts": 1}]
    read = transmissions.safe_json_loads

    def land_in_between(*args, **kwargs):
        if theirs:
            with sqlite3.connect(path) as other:
                other.execute("UPDATE events SET data = ?", (json.dumps(theirs.pop()),))
        return read(*args, **kwargs)

    async with aiosqlite.connect(path) as db:
        db.row_factory = aiosqlite.Row
        await db.executescript(SCHEMA)
        await db.execute("INSERT INTO ships (id, name) VALUES ('s', 'Test')")
        await db.execute(
            "INSERT INTO events (id, ship_id, type, message, data) VALUES ('e', 's', 'transmission_received', 'x', ?)",
            (json.dumps(encrypted),),
        )
        await db.commit()
        monkeypatch.setattr(transmissions, "safe_json_loads", land_in_between)
        # When this attempt fails
        await record_decryption(db, "e", False)
        data = json.loads((await db.execute_fetchall("SELECT data FROM events"))[0]["data"])
    # Then a success stays, and two failures count as two
    assert data.get("decrypted", False) is success
    assert data.get("decryption_attempts") == (None if success else 2)
