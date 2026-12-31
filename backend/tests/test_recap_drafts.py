"""Recap drafts from a language model: what it may read, and what is recorded (app/services/recap_drafts.py).

The model is a small server in this process that remembers what it was sent.
"""

import asyncio
import json
from types import SimpleNamespace

import pytest

from app.config import settings
from app.services import recap_drafts
from app.services.events import emit_event
from tests.test_authz import anon, authz_db, world  # noqa: F401 - logins for the role test

SETTINGS = "/api/recap-settings"
REQUESTS = "/api/recap-requests"
KEY = "sk-very-secret-123"


@pytest.fixture
async def model():
    """A fake service: ``seen`` holds each request, ``status`` and ``answer`` say how it replies."""
    fake = SimpleNamespace(seen=[], status=200, answer={"choices": [{"message": {"content": " Last time on... "}}]})

    async def handle(reader, writer):
        head = (await reader.readuntil(b"\r\n\r\n")).decode()
        headers = {k.lower(): v for k, v in (line.split(": ", 1) for line in head.split("\r\n")[1:] if line)}
        body = json.loads(await reader.readexactly(int(headers.get("content-length", 0))) or "null")
        fake.seen.append(SimpleNamespace(path=head.split(" ")[1], headers=headers, body=body))
        answer = fake.answer if isinstance(fake.answer, bytes) else json.dumps(fake.answer).encode()
        writer.write(f"HTTP/1.1 {fake.status} X\r\ncontent-length: {len(answer)}\r\nconnection: close\r\n\r\n".encode())
        writer.write(answer)
        await writer.drain()
        writer.close()

    server = await asyncio.start_server(handle, "127.0.0.1", 0)
    fake.url = f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}"
    yield fake
    server.close()


async def ok(call):
    resp = await call
    assert resp.status_code == 200, resp.text
    return resp.json()


@pytest.fixture
async def session(client, ship, db):
    """A running session whose every source holds a secret, and one entry that players have seen."""
    started = await ok(client.post("/api/game-sessions", json={"ship_id": ship["id"], "title": "The wreck"}))
    sid = ship["id"]
    await emit_event(db, sid, "alert", "Hull breach on deck 3")
    await emit_event(db, sid, "log_entry", "SECRET-GM ambush planned", transmitted=False, source="gm")
    message = {"text": "SECRET-CIPHER", "encrypted": True, "difficulty": "hard"}
    await emit_event(db, sid, "transmission_received", "Signal from Vex", data=message)
    await emit_event(db, sid, "transmission_received", "Hail", data={"text": "Hold your course", "encrypted": False})
    for body in [
        {"name": "Mara", "role": "Pilot", "is_npc": False, "notes": "SECRET-CREW is a spy"},
        {"name": "Jonah", "is_npc": False, "notes": "SECRET-LEFT-OUT", "in_recap": False},
        {"name": "Commander Holt", "is_npc": True, "notes": "SECRET-NPC"},
    ]:
        await ok(client.post("/api/crew", json={"ship_id": sid, **body}))
    for name, roles in [("Bridge", ["player", "gm"]), ("Plot", ["gm"])]:
        panel = await ok(client.post("/api/panels", json={
            "ship_id": sid, "name": name, "slug": name.lower(), "station_group": "command", "role_visibility": roles,
        }))
        await ok(client.post(f"/api/panels/{panel['id']}/widgets", json={
            "panel_id": panel["id"], "widget_type": "notes", "x": 0, "y": 0, "width": 6, "height": 4,
            "config": {"content": f"SECRET-NOTE-{name}"},
        }))
    return f"/api/game-sessions/{started['id']}"


async def connect(client, model, **extra):
    return await ok(client.patch(SETTINGS, json={"base_url": model.url, "model": "tiny", **extra}))


async def test_nothing_can_be_sent_until_an_admin_sets_it_up(client, session, model):
    for call in (client.get(f"{session}/draft"), client.post(f"{session}/draft"), client.post(f"{SETTINGS}/test")):
        assert (await call).status_code == 409
    await ok(client.patch(SETTINGS, json={"base_url": model.url}))
    assert (await client.post(f"{session}/draft")).status_code == 409
    assert (await client.get(REQUESTS)).json() == []


async def test_no_secret_is_sent_with_the_default_settings(client, session, model):
    await connect(client, model)
    preview = await ok(client.get(f"{session}/draft"))
    assert model.seen == []
    draft = await ok(client.post(f"{session}/draft"))

    [sent] = model.seen
    text = sent.body["messages"][1]["content"]
    assert "SECRET" not in json.dumps(sent.body)
    for expected in ("Session 1: The wreck", "Hull breach on deck 3", "Signal from Vex", "Hail: Hold your course",
                     "- Mara, Pilot"):
        assert expected in text
    assert "Jonah" not in text and "Holt" not in text
    # The preview and the record show exactly what was sent
    assert preview["messages"] == draft["sent"] == sent.body["messages"]
    assert (sent.path, sent.body["model"], draft["received"]) == ("/v1/chat/completions", "tiny", "Last time on...")
    # The GM decides what to do with a draft
    assert (await client.get(session)).json()["recap"] == ""


@pytest.mark.parametrize(("switch", "secrets"), [
    ("use_gm_events", {"SECRET-GM"}),
    ("use_crew_notes", {"SECRET-CREW"}),
    ("use_shared_notes", {"SECRET-NOTE-Bridge"}),
])
async def test_each_switch_adds_only_its_own_source(client, session, model, switch, secrets):
    await connect(client, model, **{switch: True})
    text = json.dumps(await ok(client.get(f"{session}/draft")))
    found = {s for s in ("SECRET-GM", "SECRET-CIPHER", "SECRET-CREW", "SECRET-LEFT-OUT", "SECRET-NPC",
                         "SECRET-NOTE-Bridge", "SECRET-NOTE-Plot") if s in text}
    assert found == secrets


async def test_the_player_log_can_be_switched_off(client, session, model):
    await connect(client, model, use_player_log=False)
    assert "Hull breach" not in json.dumps(await ok(client.get(f"{session}/draft")))


async def test_a_long_log_says_what_it_left_out(client, session, model, monkeypatch):
    monkeypatch.setattr(recap_drafts, "MAX_LOG_LINES", 1)
    await connect(client, model)
    text = (await ok(client.get(f"{session}/draft")))["messages"][1]["content"]
    assert "(2 earlier entries left out)\n- Hail: Hold your course" in text
    assert "Hull breach" not in text


async def test_prompts_can_be_changed_and_restored(client, session, model):
    before = await connect(client, model)
    changed = await ok(client.patch(SETTINGS, json={"system_prompt": "Be brief.", "recap_prompt": "As a poem."}))
    assert (changed["system_prompt"], changed["recap_prompt"]) == ("Be brief.", "As a poem.")
    messages = (await ok(client.get(f"{session}/draft")))["messages"]
    assert messages[0]["content"] == "Be brief."
    assert messages[1]["content"].startswith("As a poem.\n")
    for prompt in ("system_prompt", "recap_prompt"):
        restored = await ok(client.patch(SETTINGS, json={prompt: None}))
        assert restored[prompt] == restored[f"default_{prompt}"] == before[prompt] != ""


async def test_the_key_is_sent_to_the_model_and_shown_to_nobody(client, session, model):
    shown = await connect(client, model, api_key=KEY)
    assert shown["has_key"] is True
    model.status, model.answer = 401, {"error": f"Incorrect API key provided: {KEY}"}
    failed = await client.post(f"{session}/draft")
    assert model.seen[0].headers["authorization"] == f"Bearer {KEY}"
    assert failed.status_code == 502
    assert "401" in failed.json()["detail"]
    everything = [shown, failed.json(), (await client.get(SETTINGS)).json(), (await client.get(REQUESTS)).json()]
    assert KEY not in json.dumps(everything)
    assert "[key]" in failed.json()["detail"]


async def test_the_models_of_the_server_can_be_listed(client, model):
    assert (await client.get(f"{SETTINGS}/models")).status_code == 409
    # A name is not needed yet: the list is where an admin finds it
    await ok(client.patch(SETTINGS, json={"base_url": model.url, "api_key": KEY}))
    model.answer = {"data": [{"id": "qwen"}, {"id": "Llama"}, {"id": "qwen"}]}
    assert await ok(client.get(f"{SETTINGS}/models")) == ["Llama", "qwen"]
    [asked] = model.seen
    assert (asked.path, asked.headers["authorization"], asked.body) == ("/v1/models", f"Bearer {KEY}", None)

    for model.status, model.answer in [(401, f"Bad key {KEY}"), (200, {"models": []}), (200, []), (200, {"data": ["x"]})]:
        failed = await client.get(f"{SETTINGS}/models")
        assert failed.status_code == 502
        assert KEY not in failed.text
    assert (await client.get(REQUESTS)).json() == []


async def test_a_slow_server_does_not_block_the_app(concurrent_client):
    # Given a server that accepts the request and doesn't answer it
    asked, release = asyncio.Event(), asyncio.Event()

    async def handle(reader, writer):
        asked.set()
        await release.wait()
        writer.close()

    server = await asyncio.start_server(handle, "127.0.0.1", 0)
    address = f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}"
    ship = await ok(concurrent_client.post("/api/ships", json={"name": "Slow", "seed_type": "blank"}))
    await ok(concurrent_client.patch(SETTINGS, json={"base_url": address}))
    listing = asyncio.create_task(concurrent_client.get(f"{SETTINGS}/models"))
    try:
        await asyncio.wait_for(asked.wait(), 5)
        # Then the ship can change meanwhile
        await asyncio.wait_for(ok(concurrent_client.patch(f"/api/ships/{ship['id']}", json={"name": "Fast"})), 3)
    finally:
        release.set()
        assert (await listing).status_code == 502
        server.close()


async def test_another_server_does_not_get_the_old_key(client, session, model):
    await ok(client.patch(SETTINGS, json={"base_url": "https://good.example/v1", "model": "m", "api_key": KEY}))
    # Another path on the same server keeps it
    assert (await ok(client.patch(SETTINGS, json={"base_url": "https://good.example/v2"})))["has_key"] is True
    assert (await connect(client, model))["has_key"] is False
    await ok(client.post(f"{SETTINGS}/test"))
    assert "authorization" not in model.seen[0].headers


@pytest.mark.parametrize("address", ["ftp://host", "host:11434", "http://", "http://me:pw@host", "http://host/v1?key=1",
                                     "http://host:abc", "http://host:99999"])
async def test_wrong_addresses_are_refused(client, address):
    assert (await client.patch(SETTINGS, json={"base_url": address})).status_code == 422


async def test_a_key_pasted_with_its_newline_works_and_does_not_leak(client, model):
    await connect(client, model, api_key=f" {KEY}\n")
    await ok(client.post(f"{SETTINGS}/test"))
    assert model.seen[0].headers["authorization"] == f"Bearer {KEY}"


@pytest.mark.parametrize("key", ["two\nlines", "schlüssel"])
async def test_a_key_that_no_header_can_carry_is_refused(client, key):
    assert (await client.patch(SETTINGS, json={"api_key": key})).status_code == 422


@pytest.mark.parametrize("difficulty", ["easy", None])
async def test_a_message_nobody_decrypted_is_not_sent_in_part(client, session, ship, db, model, difficulty):
    # The easy minigame shows players the start of each fragment, here every word
    data = {"text": "The captain betrayed us all", "encrypted": True, "difficulty": difficulty}
    await emit_event(db, ship["id"], "transmission_received", "Unknown sender", data=data)
    await connect(client, model)
    text = (await ok(client.get(f"{session}/draft")))["messages"][1]["content"]
    assert "- Unknown sender\n" in text
    assert "captain" not in text


async def test_a_left_out_character_is_not_in_the_log_either(client, session, ship, model):
    crew = {c["name"]: c["id"] for c in await ok(client.get("/api/crew", params={"ship_id": ship["id"]}))}
    for name in ("Mara", "Jonah"):
        await ok(client.patch(f"/api/crew/{crew[name]}", json={"status": "incapacitated"}))
    await connect(client, model, use_gm_events=True)
    text = (await ok(client.get(f"{session}/draft")))["messages"][1]["content"]
    assert "Mara: incapacitated" in text
    assert "Jonah" not in text
    # Once a character is deleted, nothing says anymore whether they were left out
    await ok(client.delete(f"/api/crew/{crew['Jonah']}"))
    assert "Jonah" not in json.dumps(await ok(client.get(f"{session}/draft")))


async def test_players_do_not_learn_who_is_left_out(client, session, ship):
    listing = {"url": "/api/crew", "params": {"ship_id": ship["id"]}}
    assert {c["name"] for c in await ok(client.get(**listing)) if not c["in_recap"]} == {"Jonah"}
    seen = await ok(client.get(**listing, headers={"X-View-As": "player"}))
    assert {c["in_recap"] for c in seen} == {True}


async def test_a_ship_deleted_while_the_model_thinks_is_not_found(client, session, ship, db, model, monkeypatch):
    async def complete(row, messages):
        await db.execute("DELETE FROM ships WHERE id = ?", (ship["id"],))
        await db.commit()
        return "Too late"

    await connect(client, model)
    monkeypatch.setattr(recap_drafts, "_complete", complete)
    assert (await client.post(f"{session}/draft")).status_code == 404


async def test_every_request_is_recorded_also_when_it_fails(client, session, ship, model):
    await connect(client, model)
    await ok(client.post(f"{SETTINGS}/test"))
    await ok(client.post(f"{session}/draft"))
    for model.status, model.answer in [(500, {}), (200, {"choices": []}), (200, {"choices": [{"message": {"content": ""}}]})]:
        assert (await client.post(f"{session}/draft")).status_code == 502
    await ok(client.patch(SETTINGS, json={"base_url": "http://127.0.0.1:1"}))
    assert (await client.post(f"{session}/draft")).status_code == 502

    record = (await client.get(REQUESTS)).json()
    assert len(record) == 6
    assert all(bool(r["received"]) != bool(r["error"]) and r["finished_at"] and r["sent"] for r in record)
    assert [bool(r["error"]) for r in reversed(record)] == [False, False, True, True, True, True]
    # The connection test belongs to no ship
    of_ship = (await client.get(REQUESTS, params={"ship_id": ship["id"]})).json()
    assert len(of_ship) == 5
    assert {(r["ship_name"], r["session_number"]) for r in of_ship} == {(ship["name"], 1)}
    ids = {"ship_id": ship["id"], "session_id": session.rsplit("/", 1)[1]}
    assert await ok(client.get(REQUESTS, params=ids)) == of_ship
    assert await ok(client.get(REQUESTS, params={**ids, "session_id": "another"})) == []


async def test_a_web_page_instead_of_an_answer_is_shown(client, model):
    await connect(client, model)
    model.answer = b"<title>Model server</title>"
    for call in (client.post(f"{SETTINGS}/test"), client.get(f"{SETTINGS}/models")):
        assert "unexpected answer: <title>Model server" in (await call).json()["detail"]


async def test_who_may_do_what(world, model):  # noqa: F811
    admin, gm, player, sid = (world[k] for k in ("admin", "gm", "player", "ship_id"))
    await connect(admin, model)
    session = (await ok(gm.post("/api/game-sessions", json={"ship_id": sid})))["id"]
    url = f"/api/game-sessions/{session}"

    for caller in (gm, player):
        assert (await caller.get(SETTINGS)).status_code == 403
        assert (await caller.patch(SETTINGS, json={"use_gm_events": True})).status_code == 403
        assert (await caller.post(f"{SETTINGS}/test")).status_code == 403
        assert (await caller.get(f"{SETTINGS}/models")).status_code == 403
    assert (await admin.get(SETTINGS, headers={"X-View-As": "player"})).status_code == 403

    assert (await ok(gm.post(f"{url}/draft")))["requested_by"] == "gm"
    assert len(await ok(gm.get(REQUESTS, params={"ship_id": sid}))) == 1
    assert (await gm.get(REQUESTS)).status_code == 400

    for call in (player.get(f"{url}/draft"), player.post(f"{url}/draft"), player.get(REQUESTS, params={"ship_id": sid})):
        assert (await call).status_code in (403, 404)
    assert len(model.seen) == 1
    assert settings.auth_enabled
