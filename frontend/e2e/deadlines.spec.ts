import { test, expect, type APIRequestContext, type Page } from './console';

async function demoShip(request: APIRequestContext): Promise<string> {
  const ships = await (await request.get('/api/ships')).json();
  return ships[0].id;
}

async function openPanelWith(page: Page, request: APIRequestContext, shipId: string, widgetType: string) {
  const panels = await (await request.get(`/api/panels?ship_id=${shipId}`)).json();
  for (const panel of panels) {
    const full = await (await request.get(`/api/panels/${panel.id}`)).json();
    if (panel.role_visibility.includes('player') && full.widgets.some((w: { widget_type: string }) => w.widget_type === widgetType)) {
      await page.goto(`/${shipId}/panel/${panel.slug}`);
      return;
    }
  }
  throw new Error(`No player panel shows ${widgetType}`);
}

test('a countdown runs its scenario at zero with only a player screen open', async ({ page, request }) => {
  const shipId = await demoShip(request);
  const scenario = await (
    await request.post('/api/scenarios', {
      data: { ship_id: shipId, name: 'Zero hour', actions: [{ type: 'set_posture', value: 'red' }] },
    })
  ).json();
  await page.addInitScript(() => localStorage.setItem('starship-hud-role', 'player'));
  await openPanelWith(page, request, shipId, 'task_queue');
  await expect(page.locator('.react-grid-item').first()).toBeVisible();
  await expect(page.locator('.condition-band')).toHaveCount(0);

  const timer = await (
    await request.post('/api/timers', {
      data: { ship_id: shipId, label: 'Zero hour', duration_seconds: 1, scenario_id: scenario.id },
    })
  ).json();
  await request.post(`/api/timers/${timer.id}/resume`);

  await expect(page.locator('.condition-band')).toContainText(/red/i, { timeout: 6000 });

  await request.delete(`/api/timers/${timer.id}`);
  await request.delete(`/api/scenarios/${scenario.id}`);
  await request.patch(`/api/ships/${shipId}/posture?posture=green`);
});

test('a task counts down on screen and leaves the queue when its time is up', async ({ page, request }) => {
  const shipId = await demoShip(request);
  await page.addInitScript(() => localStorage.setItem('starship-hud-role', 'player'));
  await openPanelWith(page, request, shipId, 'task_queue');
  await request.post('/api/tasks', {
    data: { ship_id: shipId, title: 'Vent plasma', station: 'engineering', time_limit: 5 },
  });

  const task = page.locator('.task-item', { hasText: 'Vent plasma' });
  const clock = task.locator('.task-timer');
  await expect(clock).toBeVisible();
  const first = await clock.textContent();
  await expect(clock).not.toHaveText(first!, { timeout: 2500 });
  await expect(task).toHaveCount(0, { timeout: 8000 });
});

test('a weapon fires again after its cooldown', async ({ page, request }) => {
  const shipId = await demoShip(request);
  const assets = await (await request.get(`/api/assets?ship_id=${shipId}`)).json();
  const weapon = assets.find((a: { id: string }) => a.id.endsWith('asset_torpedoes_fore'));
  await request.patch(`/api/assets/${weapon.id}`, {
    data: { cooldown: 1, is_armed: true, is_ready: true, status: 'operational', depends_on: [], ammo_current: 5 },
  });
  await page.addInitScript(() => localStorage.setItem('starship-hud-role', 'player'));
  await openPanelWith(page, request, shipId, 'asset_display');

  const fire = page
    .locator('.weapon-compact', { hasText: weapon.name })
    .getByRole('button', { name: 'FIRE', exact: true });
  await fire.click();
  await expect(fire).toHaveCount(0);
  await expect(fire).toBeEnabled({ timeout: 4000 });
  await fire.click();
  await expect(fire).toHaveCount(0);

  // The button already changes while the shot is on its way to the server
  const ammo = async () => (await (await request.get(`/api/assets/${weapon.id}`)).json()).ammo_current;
  await expect.poll(ammo).toBe(3);
});

test('a timer that waits for the GM can be triggered at zero', async ({ page, request }) => {
  const shipId = await demoShip(request);
  const scenario = await (
    await request.post('/api/scenarios', {
      data: { ship_id: shipId, name: 'On my word', actions: [{ type: 'emit_event', data: { message: 'Now' } }] },
    })
  ).json();
  await page.addInitScript(() => localStorage.setItem('starship-hud-role', 'gm'));
  await page.goto(`/${shipId}/admin/timers`);

  await page.getByRole('button', { name: /(add|new|create).*timer/i }).first().click();
  const form = page.locator('.modal-content');
  await form.locator('input[type="text"]').fill('Ambush');
  await form.locator('input[type="number"]').first().fill('0');
  await form.locator('input[type="number"]').last().fill('1');
  await form.locator('select').last().selectOption(scenario.id);
  await form.getByLabel('Run it automatically at zero').uncheck();
  if (process.env.SHOT) await form.screenshot({ path: process.env.SHOT });
  await form.getByRole('button', { name: 'Add Timer' }).click();

  const row = page.locator('tr', { hasText: 'Ambush' });
  await row.getByRole('button', { name: 'Resume' }).click();
  await expect(row).toContainText('Expired', { timeout: 5000 });
  await page.waitForTimeout(1500); // longer than one server check
  await expect(row).toHaveCount(1);
  await row.getByRole('button', { name: 'Trigger' }).click();
  await expect(row).toHaveCount(0);

  await request.delete(`/api/scenarios/${scenario.id}`);
});

test('a stopwatch changed to a countdown gets the duration the form shows', async ({ page, request }) => {
  const shipId = await demoShip(request);
  const timer = await (
    await request.post('/api/timers', { data: { ship_id: shipId, label: 'Air left', direction: 'countup' } })
  ).json();
  await page.addInitScript(() => localStorage.setItem('starship-hud-role', 'gm'));
  await page.goto(`/${shipId}/admin/timers`);
  await page.getByRole('button', { name: 'More actions for Air left' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const form = page.locator('.modal-content');
  await form.getByText('Countdown', { exact: true }).click();
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH');
  await form.getByRole('button', { name: /save/i }).click();
  await saved;

  const after = await (await request.get(`/api/timers/${timer.id}`)).json();
  expect([after.direction, after.duration_seconds]).toEqual(['countdown', 300]);
  await request.delete(`/api/timers/${timer.id}`);
});

test('a cooldown that is cleared while it runs still ends', async ({ page, request }) => {
  const shipId = await demoShip(request);
  const assets = await (await request.get(`/api/assets?ship_id=${shipId}`)).json();
  const weapon = assets.find((a: { id: string }) => a.id.endsWith('asset_torpedoes_fore'));
  await request.patch(`/api/assets/${weapon.id}`, {
    data: { cooldown: 3, is_armed: true, is_ready: true, status: 'operational', depends_on: [], ammo_current: 5 },
  });
  await page.addInitScript(() => localStorage.setItem('starship-hud-role', 'player'));
  await openPanelWith(page, request, shipId, 'asset_display');
  const fire = page
    .locator('.weapon-compact', { hasText: weapon.name })
    .getByRole('button', { name: 'FIRE', exact: true });
  await fire.click();
  await expect(fire).toHaveCount(0);
  await request.patch(`/api/assets/${weapon.id}`, { data: { cooldown: null } });
  await expect(fire).toBeEnabled({ timeout: 6000 });
});
