"""
Drafts of a session's recap from a language model (Ollama, or any OpenAI-compatible service).

Off until an admin names a server and a model. The GM reads and edits every draft: nothing
here writes a recap or shows one to players.

What the model may read is decided here, by leaving text out of the request, and never by
asking the model to keep a secret. Every message to a model is recorded before it is sent.
"""

import json
import uuid
from urllib.parse import urlsplit

import aiosqlite
import httpx

from app.services import game_sessions
from app.services.authz import panel_visible_to_players
from app.services.errors import ConflictError, NotFoundError, ServiceError
from app.services.events import now_iso
from app.utils import safe_json_loads

DEFAULT_SYSTEM_PROMPT = (
    "You write the recap that opens the next session of a tabletop science fiction campaign. "
    "Use only what the notes below say. Do not invent events, names or motives, and do not guess what "
    "happens next."
)
DEFAULT_RECAP_PROMPT = (
    "Write a recap of this session in the style of \"Last time on...\". Use the past tense and at most "
    "150 words. Name the crew where the notes do. End on the situation the crew is in now."
)
# Enough for a long evening. A small local model silently forgets the start of anything longer
MAX_LOG_LINES = 400
# A local model on a slow computer can think for minutes
TIMEOUT = httpx.Timeout(300, connect=10)
MAX_ERROR_LENGTH = 500
LIST_TIMEOUT = 10
SELECT_REQUESTS = """
    SELECT r.*, ships.name AS ship_name, s.number AS session_number FROM recap_requests r
    LEFT JOIN ships ON ships.id = r.ship_id LEFT JOIN game_sessions s ON s.id = r.session_id
"""


async def settings_row(db: aiosqlite.Connection) -> dict:
    await db.execute("INSERT OR IGNORE INTO recap_settings (id) VALUES (1)")
    return dict(await (await db.execute("SELECT * FROM recap_settings")).fetchone())


def public_settings(row: dict) -> dict:
    """The settings without the key."""
    return {
        **{k: v for k, v in row.items() if k != "api_key"},
        "has_key": bool(row["api_key"]),
        "system_prompt": row["system_prompt"] or DEFAULT_SYSTEM_PROMPT,
        "recap_prompt": row["recap_prompt"] or DEFAULT_RECAP_PROMPT,
        "default_system_prompt": DEFAULT_SYSTEM_PROMPT,
        "default_recap_prompt": DEFAULT_RECAP_PROMPT,
    }


async def update_settings(db: aiosqlite.Connection, changes: dict) -> dict:
    row = await settings_row(db)
    if "base_url" in changes and _server(changes["base_url"]) != _server(row["base_url"]):
        # Otherwise anyone who may change the address could have the key sent to a server of their own
        changes = {"api_key": None, **changes}
    for column, value in changes.items():
        await db.execute(f"UPDATE recap_settings SET {column} = ?", (value,))  # noqa: S608 - a model field
    return await settings_row(db)


def _server(address: str | None) -> tuple:
    parts = urlsplit(address or "")
    return parts.scheme, parts.hostname, parts.port


async def build_messages(db: aiosqlite.Connection, session: dict, row: dict) -> list[dict]:
    """The exact messages for a session, holding only what the settings allow."""
    ship_id = session["ship_id"]
    cursor = await db.execute(
        "SELECT id, name, role, notes, is_npc FROM crew WHERE ship_id = ? AND in_recap = 1 ORDER BY name", (ship_id,)
    )
    allowed = [dict(member) for member in await cursor.fetchall()]
    crew = [member for member in allowed if not member["is_npc"]]

    events = await game_sessions.events_during(db, session)
    sections = [_log_section(events, row, {member["id"] for member in allowed})]
    sections.append(("Crew", [f"{m['name']}, {m['role']}" if m["role"] else m["name"] for m in crew]))
    if row["use_crew_notes"]:
        sections.append(("Private notes on the crew", [f"{m['name']}: {m['notes']}" for m in crew if m["notes"]]))
    if row["use_shared_notes"]:
        sections.append(("Notes on the consoles", await _shared_notes(db, ship_id)))

    title = f"Session {session['number']}" + (f": {session['title']}" if session["title"] else "")
    text = [row["recap_prompt"] or DEFAULT_RECAP_PROMPT, title]
    text += [f"{heading}:\n" + "\n".join(f"- {line}" for line in lines) for heading, lines in sections if lines]
    return [
        {"role": "system", "content": row["system_prompt"] or DEFAULT_SYSTEM_PROMPT},
        {"role": "user", "content": "\n\n".join(text)},
    ]


def _log_section(events: list[dict], row: dict, crew_ids: set[str]) -> tuple[str, list[str]]:
    lines = []
    for event in events:
        allowed = row["use_player_log"] if event["transmitted"] else row["use_gm_events"]
        if not allowed or event["type"] == "game_session":
            continue
        data = safe_json_loads(event["data"], default={}) or {}
        # Also skips deleted crew, because nothing says anymore whether they were left out
        if "crew_id" in data and data["crew_id"] not in crew_ids:
            continue
        # A message nobody decrypted stays secret, also when GM entries are allowed. The text with
        # blacked-out letters that players get won't do: it leaves the start of some words readable
        secret = data.get("encrypted") and not data.get("decrypted")
        text = data.get("text") if event["type"] == "transmission_received" and not secret else None
        lines.append(f"{event['message']}: {text}" if text else event["message"])
    left_out = len(lines) - MAX_LOG_LINES
    if left_out > 0:
        lines = [f"({left_out} earlier entries left out)", *lines[left_out:]]
    return "Ship log, oldest first", lines


async def _shared_notes(db: aiosqlite.Connection, ship_id: str) -> list[str]:
    cursor = await db.execute(
        """
        SELECT w.config, p.name, p.role_visibility FROM widget_instances w JOIN panels p ON p.id = w.panel_id
        WHERE p.ship_id = ? AND w.widget_type = 'notes' ORDER BY p.sort_order, p.name
        """,
        (ship_id,),
    )
    notes = []
    for widget in await cursor.fetchall():
        content = (safe_json_loads(widget["config"], default={}) or {}).get("content")
        # Notes on a GM-only console aren't shared with anyone
        if content and panel_visible_to_players(widget["role_visibility"]):
            notes.append(f"{widget['name']}: {content}")
    return notes


async def preview(db: aiosqlite.Connection, session_id: str) -> dict:
    """What ``draft`` would send now."""
    session = await game_sessions.get(db, session_id)
    row = await _connection(db)
    return {"address": row["base_url"], "model": row["model"], "messages": await build_messages(db, session, row)}


async def draft(db: aiosqlite.Connection, session_id: str, requested_by: str) -> dict:
    """Ask the model for a recap of the session. Returns the recorded request."""
    session = await game_sessions.get(db, session_id)
    row = await _connection(db)
    messages = await build_messages(db, session, row)
    return await _ask(db, row, messages, requested_by, ship_id=session["ship_id"], session_id=session_id)


async def test_connection(db: aiosqlite.Connection, requested_by: str) -> dict:
    """Ask the model for one word, with nothing from any ship."""
    messages = [{"role": "user", "content": "Reply with the word OK."}]
    return await _ask(db, await _connection(db), messages, requested_by)


async def list_models(db: aiosqlite.Connection) -> list[str]:
    """The names of the models that the server offers. Sends it nothing but the key."""
    row = await settings_row(db)
    if not row["base_url"]:
        raise ConflictError("Save a server address first.")
    try:
        async with httpx.AsyncClient(timeout=LIST_TIMEOUT) as client:
            answer = _answer(await client.get(f"{_api_url(row)}/models", headers=_headers(row)))
        try:
            return sorted({str(model["id"]) for model in answer["data"]}, key=str.lower)
        except (KeyError, TypeError):
            raise ValueError("it did not send a list of models") from None
    except (httpx.HTTPError, httpx.InvalidURL, ValueError) as e:
        raise ServiceError(f"No list of models: {_explain(e, row['api_key'])}", status_code=502) from None


async def _connection(db: aiosqlite.Connection) -> dict:
    row = await settings_row(db)
    if not row["base_url"] or not row["model"]:
        raise ConflictError("No language model is set up. An admin can name a server and a model in the settings.")
    return row


async def _ask(
    db: aiosqlite.Connection,
    row: dict,
    messages: list[dict],
    requested_by: str,
    *,
    ship_id: str | None = None,
    session_id: str | None = None,
) -> dict:
    """Record the request, send it, and record the answer or the error."""
    request_id = str(uuid.uuid4())
    await db.execute(
        """
        INSERT INTO recap_requests (id, ship_id, session_id, requested_by, address, model, sent, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (request_id, ship_id, session_id, requested_by, row["base_url"], row["model"], json.dumps(messages), now_iso()),
    )
    # Saved before sending, so that the record exists even if the server stops while it waits.
    # It also ends the transaction, which would block every other change until the answer comes
    await db.commit()

    received = error = None
    try:
        received = await _complete(row, messages)
    except (httpx.HTTPError, httpx.InvalidURL, ValueError) as e:
        error = _explain(e, row["api_key"])
    await db.execute(
        "UPDATE recap_requests SET received = ?, error = ?, finished_at = ? WHERE id = ?",
        (received, error, now_iso(), request_id),
    )
    await db.commit()
    if error:
        raise ServiceError(f"The language model did not answer: {error}", status_code=502)
    cursor = await db.execute(f"{SELECT_REQUESTS} WHERE r.id = ?", (request_id,))
    if (record := await cursor.fetchone()) is None:
        raise NotFoundError("The ship was deleted while the language model was answering")
    return parse_request(record)


def _api_url(row: dict) -> str:
    # Ollama and most others answer under /v1, which is easily forgotten
    return row["base_url"] if urlsplit(row["base_url"]).path else row["base_url"] + "/v1"


def _headers(row: dict) -> dict:
    return {"Authorization": f"Bearer {row['api_key']}"} if row["api_key"] else {}


def _answer(response: httpx.Response) -> dict:
    if not response.is_success:
        raise ValueError(f"{response.status_code} {response.text}")
    try:
        return response.json()
    except ValueError:
        # Often a web page, because the address is that of the server's own UI
        raise ValueError(f"unexpected answer: {response.text}") from None


async def _complete(row: dict, messages: list[dict]) -> str:
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        response = await client.post(
            f"{_api_url(row)}/chat/completions",
            json={"model": row["model"], "messages": messages},
            headers=_headers(row),
        )
    answer = _answer(response)
    try:
        text = answer["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError):
        raise ValueError(f"unexpected answer: {response.text}") from None
    if not isinstance(text, str) or not text.strip():
        raise ValueError("the answer was empty")
    return text.strip()


def _explain(error: Exception, api_key: str | None) -> str:
    text = str(error) or type(error).__name__
    # Some services repeat the key in their error message
    if api_key:
        text = text.replace(api_key, "[key]")
    return text[:MAX_ERROR_LENGTH]


def parse_request(row: aiosqlite.Row) -> dict:
    return {**dict(row), "sent": safe_json_loads(row["sent"], default=[])}


async def list_requests(
    db: aiosqlite.Connection, ship_id: str | None, session_id: str | None, limit: int
) -> list[dict]:
    """The record of requests, newest first: one ship's, one session's, or all."""
    cursor = await db.execute(
        f"""{SELECT_REQUESTS}
        WHERE (? IS NULL OR r.ship_id = ?) AND (? IS NULL OR r.session_id = ?) ORDER BY r.created_at DESC LIMIT ?""",
        (ship_id, ship_id, session_id, session_id, limit),
    )
    return [parse_request(row) for row in await cursor.fetchall()]
