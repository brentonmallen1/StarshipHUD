import { test, expect, type APIRequestContext, type Page } from './console';

const demoShip = async (request: APIRequestContext): Promise<string> =>
  (await (await request.get('/api/ships')).json())[0].id;

const asRole = (page: Page, role: 'gm' | 'player') =>
  page.addInitScript((r) => localStorage.setItem('starship-hud-role', r), role);

const log = (message: string) => ({ type: 'emit_event', data: { type: 'alert', severity: 'warning', message } });

async function create(request: APIRequestContext, shipId: string, name: string, actions: object[]) {
  const resp = await request.post('/api/scenarios', { data: { ship_id: shipId, name, actions } });
  expect(resp.status()).toBe(200);
  return (await resp.json()).id as string;
}

async function messages(request: APIRequestContext, shipId: string): Promise<string[]> {
  const events = await (await request.get(`/api/events?ship_id=${shipId}&limit=30`)).json();
  return events.map((e: { message: string }) => e.message);
}

/** Leaves the shared demo ship as the other tests expect it. */
async function cleanUp(request: APIRequestContext, shipId: string, scenarioIds: string[]) {
  for (const run of await (await request.get(`/api/scenarios/running?ship_id=${shipId}`)).json()) {
    await request.post(`/api/scenarios/running/${run.id}/stop?ship_id=${shipId}`);
  }
  for (const run of await (await request.get(`/api/scenarios/runs?ship_id=${shipId}`)).json()) {
    await request.post(`/api/scenarios/runs/${run.id}/undo`);
  }
  for (const id of scenarioIds) await request.delete(`/api/scenarios/${id}`);
}

test('the GM writes a timed scenario, watches it and stops it', async ({ page, request }) => {
  await asRole(page, 'gm');
  const shipId = await demoShip(request);
  const id = await create(request, shipId, 'Debris field', [log('Sensor ghosts')]);

  // Given a wait and a second action added in the editor
  await page.goto(`/${shipId}/admin/scenarios`);
  const card = page.locator('.scenario-card', { hasText: 'Debris field' });
  await card.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.getByRole('button', { name: '+ Add Wait' }).click();
  await page.getByLabel('Wait', { exact: true }).fill('45');
  await expect(page.locator('.wait-row')).toContainText('next steps at 0:45');
  await page.getByRole('button', { name: '+ Add Action' }).click();
  await expect(page.locator('.action-number')).toHaveText(['1', '2']);
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await expect(card).toContainText('2 actions');

  // When it runs, the header counts down to the second step instead of offering an undo
  await card.getByRole('button', { name: 'Execute' }).click();
  await expect(page.getByText('Scenario started: 1 timed step to come')).toBeVisible();
  const cue = page.locator('.running-scenario');
  await expect(cue).toContainText(/Debris field.*Step 2 of 2 in.*0:4\d/);
  await expect(page.locator('.undo-control')).toHaveCount(0);

  // And the details say what ran and what comes
  await cue.getByRole('button', { name: /Step 2 of 2/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Running: Debris field' });
  await expect(dialog.getByRole('row', { name: /0:00 Alert: Sensor ghosts/ })).toContainText('Done');
  await expect(dialog.getByRole('row', { name: /0:45 .*degraded/ })).toContainText('Next');

  // Then stopping it closes everything and offers the undo of what ran
  await dialog.getByRole('button', { name: 'Stop' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(cue).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Undo: Debris field' })).toBeVisible();
  await cleanUp(request, shipId, [id]);
});

test('a later step reaches the ship by itself and then the undo returns', async ({ page, request }) => {
  await asRole(page, 'gm');
  const shipId = await demoShip(request);
  const id = await create(request, shipId, 'Two beats', [log('Beat one'), { type: 'wait', value: 2 }, log('Beat two')]);
  await page.goto(`/${shipId}/admin/timers`);
  await expect(page.locator('.admin-nav')).toBeVisible();

  await request.post(`/api/scenarios/${id}/execute`);
  await expect(page.locator('.running-scenario')).toContainText('Two beats');
  expect(await messages(request, shipId)).not.toContain('Beat two');

  await expect(page.getByRole('button', { name: 'Undo: Two beats' })).toBeVisible({ timeout: 5000 });
  await expect(page.locator('.running-scenario')).toHaveCount(0);
  expect(await messages(request, shipId)).toContain('Beat two');
  await cleanUp(request, shipId, [id]);
});

test('a step that fails says so in the header until the GM dismisses it', async ({ page, request }) => {
  await asRole(page, 'gm');
  const shipId = await demoShip(request);
  await request.post('/api/system-states', { data: { id: 'test-gone', ship_id: shipId, name: 'Test Gone', value: 90 } });
  const id = await create(request, shipId, 'Broken', [
    log('Fine'), { type: 'wait', value: 1 }, { type: 'set_value', target: 'test-gone', value: 5 },
  ]);
  await page.goto(`/${shipId}/admin/timers`);
  await request.post(`/api/scenarios/${id}/execute`);
  await request.delete('/api/system-states/test-gone');

  // Another scenario that still runs doesn't hide the failure
  const slow = await create(request, shipId, 'Slow burn', [log('a'), { type: 'wait', value: 300 }, log('b')]);
  await request.post(`/api/scenarios/${slow}/execute`);
  await expect(page.locator('.running-scenario').first()).toContainText('Slow burn');
  await page.getByRole('button', { name: 'Failed', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Failed: Broken' })).toContainText('System not found: test-gone');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Stop Slow burn' }).click();

  const cue = page.locator('.running-scenario--failed');
  await expect(cue).toContainText('Failed at Step 2 of 2');
  // The failure alone doesn't hide the undo of the last run
  await expect(page.getByRole('button', { name: 'Undo: Slow burn' })).toBeVisible();
  await cue.getByRole('button', { name: /Failed at/ }).click();
  await expect(page.getByRole('dialog')).toContainText('System not found: test-gone');
  await page.keyboard.press('Escape');
  await cue.getByRole('button', { name: 'Dismiss Broken' }).click();
  await expect(cue).toHaveCount(0);
  await cleanUp(request, shipId, [id, slow]);
});

test('several run at once, and the cue shows in Player View for GMs only', async ({ page, request }) => {
  const shipId = await demoShip(request);
  const later = await create(request, shipId, 'Slow burn', [log('a'), { type: 'wait', value: 300 }, log('b')]);
  const sooner = await create(request, shipId, 'Quick strike', [log('c'), { type: 'wait', value: 60 }, log('d')]);
  await request.post(`/api/scenarios/${later}/execute`);
  await request.post(`/api/scenarios/${sooner}/execute`);
  await asRole(page, 'gm');
  await page.goto(`/${shipId}/panels`);

  const cue = page.locator('.top-strip .running-scenario');
  await expect(cue).toContainText(/Quick strike.*\+1/);
  // Stop asks which one, because the first in line can change under the cursor
  await cue.getByRole('button', { name: 'Choose a scenario to stop' }).click();
  await expect(page.getByRole('dialog', { name: 'Running: Quick strike' })).toBeVisible();
  await page.getByRole('button', { name: 'Slow burn' }).click();
  await page.getByRole('dialog', { name: 'Running: Slow burn' }).getByRole('button', { name: 'Stop' }).click();
  await expect(cue).not.toContainText('+1');
  await expect(cue).toContainText('Quick strike');

  await page.evaluate(() => localStorage.setItem('starship-hud-role', 'player'));
  const player = await page.context().newPage();
  await asRole(player, 'player');
  await player.goto(`/${shipId}/panels`);
  await expect(player.locator('.top-strip')).toBeVisible();
  await player.waitForTimeout(500);
  await expect(player.locator('.running-scenario')).toHaveCount(0);
  await cleanUp(request, shipId, [later, sooner]);
});
