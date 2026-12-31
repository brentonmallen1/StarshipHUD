"""
Tests for authentication and user management API endpoints.
"""

import os
import pytest
from httpx import ASGITransport, AsyncClient

# Set bcrypt to a simpler backend before importing passlib
os.environ.setdefault("PASSLIB_BUILTIN_BCRYPT", "enabled")

from app.database import SCHEMA, get_db
from app.main import app
from app.config import settings
from app.services.auth import hash_password
from app.services.login_limit import MAX_PER_ACCOUNT, login_limiter


@pytest.fixture
async def auth_db():
    """Provide an in-memory SQLite database with schema and auth enabled."""
    import aiosqlite

    conn = await aiosqlite.connect(":memory:")
    conn.row_factory = aiosqlite.Row
    await conn.execute("PRAGMA foreign_keys = ON")
    await conn.executescript(SCHEMA)
    await conn.commit()
    try:
        yield conn
    finally:
        await conn.close()


@pytest.fixture
async def auth_client(auth_db):
    """Provide an httpx AsyncClient with auth enabled."""
    original_auth_enabled = settings.auth_enabled
    settings.auth_enabled = True
    login_limiter.clear()

    async def _override_get_db():
        yield auth_db

    app.dependency_overrides[get_db] = _override_get_db

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac

    app.dependency_overrides.clear()
    settings.auth_enabled = original_auth_enabled


@pytest.fixture
async def admin_user(auth_db):
    """Create an admin user for testing."""
    from nanoid import generate as nanoid

    user_id = nanoid(size=21)
    password_hash = hash_password("adminpassword")

    await auth_db.execute(
        """
        INSERT INTO users (id, username, display_name, password_hash, role, is_active)
        VALUES (?, ?, ?, ?, 'admin', 1)
        """,
        (user_id, "admin", "Test Admin", password_hash),
    )
    await auth_db.commit()

    return {
        "id": user_id,
        "username": "admin",
        "password": "adminpassword",
    }


@pytest.fixture
async def player_user(auth_db):
    """Create a player user for testing."""
    from nanoid import generate as nanoid

    user_id = nanoid(size=21)
    password_hash = hash_password("playerpassword")

    await auth_db.execute(
        """
        INSERT INTO users (id, username, display_name, password_hash, role, is_active)
        VALUES (?, ?, ?, ?, 'player', 1)
        """,
        (user_id, "player", "Test Player", password_hash),
    )
    await auth_db.commit()

    return {
        "id": user_id,
        "username": "player",
        "password": "playerpassword",
    }


# Auth Status Tests

async def test_auth_status_when_enabled(auth_client):
    """Test /api/auth/status returns enabled status."""
    resp = await auth_client.get("/api/auth/status")
    assert resp.status_code == 200
    data = resp.json()
    assert data["auth_enabled"] is True
    assert "session_lifetime_days" in data


# Login Tests

async def test_login_success(auth_client, admin_user):
    """Test successful login returns user info and sets cookie."""
    resp = await auth_client.post(
        "/api/auth/login",
        json={"username": admin_user["username"], "password": admin_user["password"]},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["user"]["username"] == "admin"
    assert data["user"]["role"] == "admin"
    assert "starship_hud_session" in resp.cookies


async def test_login_invalid_username(auth_client, admin_user):
    """Test login with invalid username fails."""
    resp = await auth_client.post(
        "/api/auth/login",
        json={"username": "nonexistent", "password": "password"},
    )
    assert resp.status_code == 401


async def test_login_invalid_password(auth_client, admin_user):
    """Test login with invalid password fails."""
    resp = await auth_client.post(
        "/api/auth/login",
        json={"username": admin_user["username"], "password": "wrongpassword"},
    )
    assert resp.status_code == 401


# Me Endpoint Tests

async def test_me_authenticated(auth_client, admin_user):
    """Test /api/auth/me returns user info when authenticated."""
    # Login first
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": admin_user["username"], "password": admin_user["password"]},
    )
    assert login_resp.status_code == 200
    cookies = login_resp.cookies

    # Get user info
    resp = await auth_client.get("/api/auth/me", cookies=cookies)
    assert resp.status_code == 200
    data = resp.json()
    assert data["username"] == "admin"
    assert data["role"] == "admin"


async def test_me_unauthenticated(auth_client):
    """Test /api/auth/me returns 401 when not authenticated."""
    resp = await auth_client.get("/api/auth/me")
    assert resp.status_code == 401


# Logout Tests

async def test_logout(auth_client, admin_user):
    """Test logout clears session."""
    # Login
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": admin_user["username"], "password": admin_user["password"]},
    )
    cookies = login_resp.cookies

    # Logout
    resp = await auth_client.post("/api/auth/logout", cookies=cookies)
    assert resp.status_code == 200

    # Verify session is invalidated
    me_resp = await auth_client.get("/api/auth/me", cookies=cookies)
    assert me_resp.status_code == 401


# User CRUD Tests (Admin Only)

async def test_list_users_as_admin(auth_client, admin_user, player_user):
    """Test admin can list all users."""
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": admin_user["username"], "password": admin_user["password"]},
    )
    cookies = login_resp.cookies

    resp = await auth_client.get("/api/users", cookies=cookies)
    assert resp.status_code == 200
    users = resp.json()
    assert len(users) >= 2
    usernames = [u["username"] for u in users]
    assert "admin" in usernames
    assert "player" in usernames


async def test_list_users_as_player_forbidden(auth_client, player_user):
    """Test player cannot list users."""
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": player_user["username"], "password": player_user["password"]},
    )
    cookies = login_resp.cookies

    resp = await auth_client.get("/api/users", cookies=cookies)
    assert resp.status_code == 403


async def test_create_user_as_admin(auth_client, admin_user):
    """Test admin can create a new user with auto-generated temp password."""
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": admin_user["username"], "password": admin_user["password"]},
    )
    cookies = login_resp.cookies

    resp = await auth_client.post(
        "/api/users",
        json={
            "username": "newuser",
            "display_name": "New User",
            "role": "gm",
        },
        cookies=cookies,
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["username"] == "newuser"
    assert data["role"] == "gm"
    # Should return temporary password
    assert "temporary_password" in data
    assert len(data["temporary_password"]) >= 8
    # Should require password change on first login
    assert data["must_change_password"] is True


async def test_create_user_can_login_with_temp_password(auth_client, admin_user):
    """Test new user can login with their temporary password."""
    # Login as admin
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": admin_user["username"], "password": admin_user["password"]},
    )
    cookies = login_resp.cookies

    # Create new user
    create_resp = await auth_client.post(
        "/api/users",
        json={
            "username": "tempuser",
            "display_name": "Temp User",
            "role": "player",
        },
        cookies=cookies,
    )
    assert create_resp.status_code == 201
    temp_password = create_resp.json()["temporary_password"]

    # Login as new user with temp password
    new_login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": "tempuser", "password": temp_password},
    )
    assert new_login_resp.status_code == 200
    user_data = new_login_resp.json()["user"]
    assert user_data["must_change_password"] is True


async def test_password_change_clears_must_change_password(auth_client, auth_db, admin_user):
    """Test that changing password clears the must_change_password flag."""
    # Login as admin
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": admin_user["username"], "password": admin_user["password"]},
    )
    cookies = login_resp.cookies

    # Create new user
    create_resp = await auth_client.post(
        "/api/users",
        json={
            "username": "mustchangeuser",
            "display_name": "Must Change User",
            "role": "player",
        },
        cookies=cookies,
    )
    temp_password = create_resp.json()["temporary_password"]

    # Login as new user
    new_login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": "mustchangeuser", "password": temp_password},
    )
    new_cookies = new_login_resp.cookies
    assert new_login_resp.json()["user"]["must_change_password"] is True

    # Change password
    change_resp = await auth_client.post(
        "/api/auth/change-password",
        json={
            "current_password": temp_password,
            "new_password": "mynewsecurepassword",
        },
        cookies=new_cookies,
    )
    assert change_resp.status_code == 200

    # Login again and verify must_change_password is false
    final_login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": "mustchangeuser", "password": "mynewsecurepassword"},
    )
    assert final_login_resp.status_code == 200
    assert final_login_resp.json()["user"]["must_change_password"] is False


async def test_forced_password_change_without_current_password(auth_client, auth_db, admin_user):
    """Test that forced password change (must_change_password=True) doesn't require current password."""
    # Login as admin
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": admin_user["username"], "password": admin_user["password"]},
    )
    cookies = login_resp.cookies

    # Create new user (must_change_password defaults to True)
    create_resp = await auth_client.post(
        "/api/users",
        json={
            "username": "forcedchangeuser",
            "display_name": "Forced Change User",
            "role": "player",
        },
        cookies=cookies,
    )
    temp_password = create_resp.json()["temporary_password"]

    # Login as the new user
    new_login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": "forcedchangeuser", "password": temp_password},
    )
    new_cookies = new_login_resp.cookies
    assert new_login_resp.json()["user"]["must_change_password"] is True

    # Change password WITHOUT providing current_password (forced change flow)
    change_resp = await auth_client.post(
        "/api/auth/change-password",
        json={
            "new_password": "mynewsecurepassword",
        },
        cookies=new_cookies,
    )
    assert change_resp.status_code == 200

    # Login with new password and verify must_change_password is cleared
    final_login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": "forcedchangeuser", "password": "mynewsecurepassword"},
    )
    assert final_login_resp.status_code == 200
    assert final_login_resp.json()["user"]["must_change_password"] is False


async def test_voluntary_password_change_requires_current_password(auth_client, player_user):
    """Test that voluntary password change (must_change_password=False) requires current password."""
    # Login as player (who doesn't have must_change_password set)
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": player_user["username"], "password": player_user["password"]},
    )
    cookies = login_resp.cookies

    # Try to change password WITHOUT current_password - should fail
    change_resp = await auth_client.post(
        "/api/auth/change-password",
        json={
            "new_password": "mynewsecurepassword",
        },
        cookies=cookies,
    )
    assert change_resp.status_code == 400
    assert "Current password is required" in change_resp.json()["detail"]


async def test_create_user_duplicate_username(auth_client, admin_user, player_user):
    """Test creating user with duplicate username fails."""
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": admin_user["username"], "password": admin_user["password"]},
    )
    cookies = login_resp.cookies

    resp = await auth_client.post(
        "/api/users",
        json={
            "username": "player",  # Already exists
            "display_name": "Duplicate",
        },
        cookies=cookies,
    )
    assert resp.status_code == 409


async def test_update_user_as_admin(auth_client, admin_user, player_user):
    """Test admin can update a user."""
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": admin_user["username"], "password": admin_user["password"]},
    )
    cookies = login_resp.cookies

    resp = await auth_client.patch(
        f"/api/users/{player_user['id']}",
        json={"display_name": "Updated Player"},
        cookies=cookies,
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["display_name"] == "Updated Player"


async def test_delete_user_as_admin(auth_client, admin_user, player_user):
    """Test admin can delete a user."""
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": admin_user["username"], "password": admin_user["password"]},
    )
    cookies = login_resp.cookies

    resp = await auth_client.delete(
        f"/api/users/{player_user['id']}",
        cookies=cookies,
    )
    assert resp.status_code == 204


async def test_admin_cannot_delete_self(auth_client, admin_user):
    """Test admin cannot delete their own account."""
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": admin_user["username"], "password": admin_user["password"]},
    )
    cookies = login_resp.cookies

    resp = await auth_client.delete(
        f"/api/users/{admin_user['id']}",
        cookies=cookies,
    )
    assert resp.status_code == 400


async def test_reset_password(auth_client, admin_user, player_user):
    """Test admin can reset a user's password."""
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": admin_user["username"], "password": admin_user["password"]},
    )
    cookies = login_resp.cookies

    resp = await auth_client.post(
        f"/api/users/{player_user['id']}/reset-password",
        cookies=cookies,
    )
    assert resp.status_code == 200
    data = resp.json()
    assert "temporary_password" in data
    assert len(data["temporary_password"]) >= 8


# Change Password Tests

async def test_change_password(auth_client, player_user):
    """Test user can change their own password."""
    # Login
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": player_user["username"], "password": player_user["password"]},
    )
    cookies = login_resp.cookies

    # Change password
    resp = await auth_client.post(
        "/api/auth/change-password",
        json={
            "current_password": player_user["password"],
            "new_password": "newpassword123",
        },
        cookies=cookies,
    )
    assert resp.status_code == 200

    # Session should be invalidated, so old cookies should fail
    me_resp = await auth_client.get("/api/auth/me", cookies=cookies)
    assert me_resp.status_code == 401

    # Should be able to login with new password
    new_login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": player_user["username"], "password": "newpassword123"},
    )
    assert new_login_resp.status_code == 200


async def test_change_password_wrong_current(auth_client, player_user):
    """Test change password fails with wrong current password."""
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": player_user["username"], "password": player_user["password"]},
    )
    cookies = login_resp.cookies

    resp = await auth_client.post(
        "/api/auth/change-password",
        json={
            "current_password": "wrongpassword",
            "new_password": "newpassword123",
        },
        cookies=cookies,
    )
    assert resp.status_code == 400


# My Ships Tests

async def test_my_ships_admin_sees_all(auth_client, auth_db, admin_user):
    """Test admin can see all ships via /auth/my-ships."""
    # Create a ship
    await auth_db.execute(
        "INSERT INTO ships (id, name) VALUES (?, ?)",
        ("ship1", "Test Ship"),
    )
    await auth_db.commit()

    # Login as admin
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": admin_user["username"], "password": admin_user["password"]},
    )
    cookies = login_resp.cookies

    # Get my ships
    resp = await auth_client.get("/api/auth/my-ships", cookies=cookies)
    assert resp.status_code == 200
    ships = resp.json()
    assert len(ships) == 1
    assert ships[0]["ship_id"] == "ship1"
    assert ships[0]["ship_name"] == "Test Ship"


async def test_my_ships_lists_every_ship_a_gm_may_open(auth_client, auth_db, player_user):
    # Given a GM without any access row, who creates a ship
    await auth_db.execute("UPDATE users SET role = 'gm' WHERE id = ?", (player_user["id"],))
    await auth_db.commit()
    login = await auth_client.post(
        "/api/auth/login",
        json={"username": player_user["username"], "password": player_user["password"]},
    )
    created = await auth_client.post("/api/ships", json={"name": "Second"}, cookies=login.cookies)
    assert created.status_code == 200
    # And a ship where an override makes them a player
    await auth_db.execute("INSERT INTO ships (id, name) VALUES ('ship1', 'First')")
    await auth_db.execute(
        "INSERT INTO ship_access (id, user_id, ship_id, role_override, can_edit) VALUES ('a1', ?, 'ship1', 'player', 0)",
        (player_user["id"],),
    )
    await auth_db.commit()
    # Then the list has both, each with the rights that they have there
    ships = (await auth_client.get("/api/auth/my-ships", cookies=login.cookies)).json()
    assert [(s["ship_name"], s["role_override"], bool(s["can_edit"])) for s in ships] == [
        ("First", "player", False),
        ("Second", None, True),
    ]


async def test_my_ships_player_sees_only_accessible(auth_client, auth_db, player_user):
    """Test player only sees ships they have access to."""
    # Create two ships
    await auth_db.execute(
        "INSERT INTO ships (id, name) VALUES (?, ?), (?, ?)",
        ("ship1", "Ship One", "ship2", "Ship Two"),
    )
    # Give player access to only ship1
    await auth_db.execute(
        "INSERT INTO ship_access (id, user_id, ship_id, role_override, can_edit) VALUES (?, ?, ?, ?, ?)",
        ("access1", player_user["id"], "ship1", "player", 0),
    )
    await auth_db.commit()

    # Login as player
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": player_user["username"], "password": player_user["password"]},
    )
    cookies = login_resp.cookies

    # Get my ships
    resp = await auth_client.get("/api/auth/my-ships", cookies=cookies)
    assert resp.status_code == 200
    ships = resp.json()
    assert len(ships) == 1
    assert ships[0]["ship_id"] == "ship1"


async def test_my_ships_includes_default_panel(auth_client, auth_db, player_user):
    """Test my-ships includes default panel from crew assignment."""
    # Create ship and panel
    await auth_db.execute("INSERT INTO ships (id, name) VALUES (?, ?)", ("ship1", "Ship One"))
    await auth_db.execute(
        "INSERT INTO panels (id, ship_id, name, slug, station_group) VALUES (?, ?, ?, ?, ?)",
        ("panel1", "ship1", "Bridge", "bridge", "command"),
    )
    # Give player access
    await auth_db.execute(
        "INSERT INTO ship_access (id, user_id, ship_id, role_override, can_edit) VALUES (?, ?, ?, ?, ?)",
        ("access1", player_user["id"], "ship1", "player", 0),
    )
    # Create crew member with default panel
    await auth_db.execute(
        """INSERT INTO crew (id, ship_id, name, user_id, default_panel_id, is_npc)
           VALUES (?, ?, ?, ?, ?, ?)""",
        ("crew1", "ship1", "Test Crew", player_user["id"], "panel1", 0),
    )
    await auth_db.commit()

    # Login as player
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": player_user["username"], "password": player_user["password"]},
    )
    cookies = login_resp.cookies

    # Get my ships
    resp = await auth_client.get("/api/auth/my-ships", cookies=cookies)
    assert resp.status_code == 200
    ships = resp.json()
    assert len(ships) == 1
    assert ships[0]["default_panel_id"] == "panel1"
    assert ships[0]["default_panel_slug"] == "bridge"


# Session secret / token hash / cookie flag tests


async def test_session_requires_matching_token_hash(auth_client, auth_db, admin_user):
    """A validly signed cookie is rejected if the session's token hash doesn't match."""
    login_resp = await auth_client.post(
        "/api/auth/login",
        json={"username": admin_user["username"], "password": admin_user["password"]},
    )
    cookies = login_resp.cookies
    assert (await auth_client.get("/api/auth/me", cookies=cookies)).status_code == 200

    await auth_db.execute("UPDATE sessions SET token_hash = 'tampered'")
    await auth_db.commit()
    assert (await auth_client.get("/api/auth/me", cookies=cookies)).status_code == 401


async def test_signed_token_without_secret_rejected(auth_client, auth_db, admin_user):
    """Old-style tokens that only carry the session id no longer authenticate."""
    import jwt

    from app.services.auth import JWT_ALGORITHM, create_session, get_secret_key

    await create_session(auth_db, admin_user["id"])
    cursor = await auth_db.execute("SELECT id FROM sessions")
    session_id = (await cursor.fetchone())["id"]
    forged = jwt.encode({"session_id": session_id, "user_id": admin_user["id"]}, get_secret_key(), JWT_ALGORITHM)
    resp = await auth_client.get("/api/auth/me", cookies={"starship_hud_session": forged})
    assert resp.status_code == 401


async def test_cookie_secure_flag_configurable(auth_client, admin_user, monkeypatch):
    monkeypatch.setattr(settings, "session_cookie_secure", True)
    resp = await auth_client.post(
        "/api/auth/login",
        json={"username": admin_user["username"], "password": admin_user["password"]},
    )
    assert "secure" in resp.headers["set-cookie"].lower()


def test_generated_secret_key_is_persisted(tmp_path, monkeypatch):
    from app.services import auth as auth_service

    key_file = tmp_path / "data" / ".secret_key"
    monkeypatch.setattr(settings, "secret_key", "")
    monkeypatch.setattr(auth_service, "_generated_secret_key", None)
    monkeypatch.setattr(auth_service, "secret_key_path", lambda: key_file)

    first = auth_service.get_secret_key()
    assert key_file.read_text() == first
    assert len(first) >= auth_service.MIN_SECRET_KEY_LENGTH
    assert (key_file.stat().st_mode & 0o777) == 0o600

    # A fresh process (cache cleared) reuses the persisted key
    monkeypatch.setattr(auth_service, "_generated_secret_key", None)
    assert auth_service.get_secret_key() == first


def test_configured_secret_key_wins(monkeypatch):
    from app.services import auth as auth_service

    monkeypatch.setattr(settings, "secret_key", "x" * 40)
    assert auth_service.get_secret_key() == "x" * 40


def test_short_secret_key_refused_when_auth_enabled(monkeypatch):
    from app.services import auth as auth_service

    monkeypatch.setattr(settings, "auth_enabled", True)
    monkeypatch.setattr(settings, "secret_key", "too-short")
    with pytest.raises(RuntimeError, match="SECRET_KEY"):
        auth_service.validate_secret_key()

    monkeypatch.setattr(settings, "auth_enabled", False)
    auth_service.validate_secret_key()  # only enforced when auth is on


async def test_repeated_wrong_passwords_are_refused(auth_client, admin_user):
    """After too many guesses even the right password must wait."""
    # Given every allowed guess was wrong
    for _ in range(MAX_PER_ACCOUNT):
        resp = await auth_client.post("/api/auth/login", json={"username": "admin", "password": "wrong"})
        assert resp.status_code == 401
    # When the right password follows
    resp = await auth_client.post("/api/auth/login", json={"username": "admin", "password": admin_user["password"]})
    # Then it is refused, with the time to wait
    assert resp.status_code == 429
    assert int(resp.headers["retry-after"]) > 0


async def test_attempts_are_counted_per_client_behind_the_proxy(auth_client, admin_user):
    credentials = {"username": "admin", "password": "wrong"}
    for _ in range(MAX_PER_ACCOUNT + 1):
        resp = await auth_client.post("/api/auth/login", json=credentials, headers={"X-Real-IP": "10.0.0.1"})
    assert resp.status_code == 429
    resp = await auth_client.post("/api/auth/login", json=credentials, headers={"X-Real-IP": "10.0.0.2"})
    assert resp.status_code == 401


async def test_disabled_account_is_only_revealed_to_its_owner(auth_client, auth_db, player_user):
    # Given a disabled account
    await auth_db.execute("UPDATE users SET is_active = 0 WHERE id = ?", (player_user["id"],))
    await auth_db.commit()
    # When someone guesses, then the answer is the same as for an unknown username
    wrong = await auth_client.post("/api/auth/login", json={"username": "player", "password": "wrong"})
    unknown = await auth_client.post("/api/auth/login", json={"username": "nobody", "password": "wrong"})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()
    # And the owner learns why they cannot log in
    owner = await auth_client.post(
        "/api/auth/login", json={"username": "player", "password": player_user["password"]}
    )
    assert (owner.status_code, owner.json()["detail"]) == (401, "Account is disabled")


async def test_temporary_password_must_be_replaced_first(auth_client, auth_db, admin_user):
    # Given an admin who logged in with a temporary password
    await auth_db.execute("UPDATE users SET must_change_password = 1 WHERE id = ?", (admin_user["id"],))
    await auth_db.commit()
    credentials = {"username": "admin", "password": admin_user["password"]}
    login = await auth_client.post("/api/auth/login", json=credentials)
    assert login.json()["user"]["must_change_password"] is True
    # When they use the API without replacing it, then everything is refused
    for path in ("/api/ships", "/api/users"):
        assert (await auth_client.get(path)).status_code == 403
    # But they can see who they are and replace it
    assert (await auth_client.get("/api/auth/me")).status_code == 200
    changed = await auth_client.post("/api/auth/change-password", json={"new_password": "a-new-password"})
    assert changed.status_code == 200
    # And after logging in again everything works
    await auth_client.post("/api/auth/login", json={"username": "admin", "password": "a-new-password"})
    assert (await auth_client.get("/api/ships")).status_code == 200
