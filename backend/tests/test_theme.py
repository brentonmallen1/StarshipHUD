"""Tests for the theme settings API."""


async def test_theme_answers_without_a_redirect(client):
    # Given the address the frontend uses, which has no trailing slash. A redirect would
    # name the port inside the container, which the browser cannot reach.
    # When the theme is saved, then read back from the cookie
    saved = await client.post("/api/theme", json={"accent_primary": "#123456"})
    assert saved.status_code == 200
    assert (await client.get("/api/theme")).json()["accent_primary"] == "#123456"
    # Then a reset restores the default
    assert (await client.delete("/api/theme")).status_code == 200
    assert (await client.get("/api/theme")).json()["accent_primary"] == "#58a6ff"


async def test_unreadable_theme_cookie_falls_back_to_the_default(client):
    client.cookies.set("starship_hud_theme", "not json")
    assert (await client.get("/api/theme")).json()["accent_primary"] == "#58a6ff"
