import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

async function demoShip(request: APIRequestContext): Promise<string> {
  const ships = await (await request.get('/api/ships')).json();
  return ships[0].id;
}

const asRole = (page: Page, role: 'player' | 'gm') =>
  page.addInitScript((value) => localStorage.setItem('starship-hud-role', value), role);

test('no demo console shows a widget that does not exist', async ({ page, request }) => {
  const shipId = await demoShip(request);
  await asRole(page, 'gm');
  const panels = await (await request.get(`/api/panels?ship_id=${shipId}`)).json();
  expect(panels.length).toBeGreaterThan(0);
  for (const panel of panels) {
    await page.goto(`/${shipId}/panel/${panel.slug}`);
    await expect(page.locator('.react-grid-item').first()).toBeVisible();
    await expect(page.getByText(/not implemented/i)).toHaveCount(0);
  }
});

test('a failed action says so', async ({ page, request }) => {
  const shipId = await demoShip(request);
  await asRole(page, 'gm');
  await page.route('**/api/timers', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 400, json: { detail: 'Timer limit reached' } })
      : route.fallback()
  );
  await page.goto(`/${shipId}/admin/timers`);
  await page.getByRole('button', { name: /(add|new|create).*timer/i }).first().click();
  await page.locator('.modal-content input[type="text"]').fill('Too many');
  await page.locator('.modal-content').getByRole('button', { name: 'Add Timer' }).click();

  await expect(page.locator('.toast-error')).toContainText('Action failed: Timer limit reached');
});

test('an emptied optional field stays empty after saving', async ({ page, request }) => {
  const shipId = await demoShip(request);
  const asset = await (
    await request.post('/api/assets', {
      data: { ship_id: shipId, name: 'Test Lance', asset_type: 'laser', damage: 40, cooldown: 5 },
    })
  ).json();
  await asRole(page, 'gm');
  await page.goto(`/${shipId}/admin/assets`);
  await page.locator('tr, .asset-card', { hasText: 'Test Lance' }).last().getByRole('button', { name: 'Edit' }).click();
  await page.locator('.form-field', { hasText: 'Damage' }).last().locator('input').fill('');
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH');
  await page.getByRole('button', { name: /save/i }).click();
  await saved;

  const after = await (await request.get(`/api/assets/${asset.id}`)).json();
  expect(after.damage).toBeNull();
  expect(after.cooldown).toBe(5);
  await request.delete(`/api/assets/${asset.id}`);
});

test('a scenario sound plays when a timer runs it, and the soundboard or the top strip stops it', async ({ page, request }) => {
  const shipId = await demoShip(request);
  const url = '/uploads/klaxon.mp3';
  const panel = await (
    await request.post('/api/panels', {
      data: { ship_id: shipId, name: 'Sounds', slug: 'sounds', station_group: 'command', role_visibility: ['player', 'gm'] },
    })
  ).json();
  await request.post(`/api/panels/${panel.id}/widgets`, {
    data: {
      panel_id: panel.id, widget_type: 'soundboard', x: 0, y: 0, width: 12, height: 12,
      config: { buttons: [{ id: 'k', label: 'Klaxon', audioUrl: url, loop: true }] },
    },
  });
  const scenario = await (
    await request.post('/api/scenarios', {
      data: { ship_id: shipId, name: 'Klaxon', actions: [{ type: 'play_audio', target: url, data: { loop: true } }] },
    })
  ).json();

  await asRole(page, 'gm');
  await page.addInitScript(() => {
    const log: string[] = [];
    Object.assign(window, { soundLog: log });
    HTMLMediaElement.prototype.play = function () {
      log.push(`play ${new URL(this.src).pathname} loop=${this.loop}`);
      this.dispatchEvent(new Event('play'));
      return Promise.resolve();
    };
    HTMLMediaElement.prototype.pause = function () {
      log.push('pause');
      this.dispatchEvent(new Event('pause'));
    };
  });
  const soundLog = () => page.evaluate(() => (window as unknown as { soundLog: string[] }).soundLog);
  await page.goto(`/${shipId}/panel/sounds`);
  const button = page.getByText('Klaxon', { exact: true });
  await expect(button).toBeVisible();

  const timer = await (
    await request.post('/api/timers', {
      data: { ship_id: shipId, label: 'Klaxon timer', duration_seconds: 1, scenario_id: scenario.id, gm_only: true },
    })
  ).json();
  await request.post(`/api/timers/${timer.id}/resume`);

  await expect.poll(async () => (await soundLog()).at(-1), { timeout: 6000 }).toBe(`play ${url} loop=true`);
  await button.click();
  await expect.poll(async () => (await soundLog()).at(-1)).toBe('pause');

  await button.click();
  await page.getByRole('button', { name: /^Stop / }).click();
  await expect.poll(async () => (await soundLog()).at(-1)).toBe('pause');
  await expect(page.getByRole('button', { name: /^Stop / })).toHaveCount(0);

  await request.delete(`/api/timers/${timer.id}`);
  await request.delete(`/api/scenarios/${scenario.id}`);
  await request.delete(`/api/panels/${panel.id}`);
});
