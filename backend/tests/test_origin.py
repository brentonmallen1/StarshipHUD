"""Tests that a page on another site cannot change a ship."""

import pytest

from app.config import settings


async def _create(client, **headers):
    return await client.post("/api/ships", json={"name": "Rocinante"}, headers=headers)


@pytest.mark.parametrize(
    "headers",
    [
        {"Origin": "https://evil.example"},
        {"Origin": "null"},
        {"Origin": "https://evil.example", "X-Forwarded-Host": "hud.example.com"},
    ],
)
async def test_change_from_another_site_is_refused(client, headers):
    # When a page on another site sends a change
    resp = await _create(client, **headers)
    # Then it is refused and nothing was created
    assert resp.status_code == 403
    assert (await client.get("/api/ships")).json() == []


@pytest.mark.parametrize(
    "headers",
    [
        {},  # not a browser
        {"Origin": "http://test"},
        {"Origin": "http://test:7891"},  # a proxy dropped the port from Host
        {"Origin": "https://hud.example.com", "X-Forwarded-Host": "hud.example.com"},
        {"Origin": "http://[fd00::5]:7891", "Host": "[fd00::5]:7891"},
        {"Origin": settings.cors_origins[0]},
    ],
)
async def test_change_from_the_hud_is_accepted(client, headers):
    assert (await _create(client, **headers)).status_code == 200
