import { test, expect, type APIRequestContext } from './console';

const demoShip = async (request: APIRequestContext): Promise<string> =>
  (await (await request.get('/api/ships')).json())[0].id;

test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('starship-hud-role', 'gm')));

test('the GM undoes a scenario from any admin page', async ({ page, request }) => {
  // Given a scenario that changed the condition, a system and the log, and a system edited since
  const shipId = await demoShip(request);
  const condition = async () => (await (await request.get(`/api/ships/${shipId}/posture`)).json()).posture;
  const before = await condition();
  const system = await (
    await request.post('/api/system-states', {
      data: { id: 'test-shutters', ship_id: shipId, name: 'Test Shutters', status: 'operational', value: 90, max_value: 100 },
    })
  ).json();
  const scenario = await (
    await request.post('/api/scenarios', {
      data: {
        ship_id: shipId, name: 'Ambush at the relay',
        actions: [
          { type: 'set_posture', value: before === 'red' ? 'yellow' : 'red' },
          { type: 'set_value', target: system.id, value: 50 },
          { type: 'emit_event', data: { type: 'alert', severity: 'critical', message: 'Raiders off the port bow' } },
        ],
      },
    })
  ).json();
  await page.goto(`/${shipId}/admin/timers`);
  await expect(page.locator('.admin-nav')).toBeVisible();
  expect((await request.post(`/api/scenarios/${scenario.id}/execute`)).status()).toBe(200);
  await request.patch(`/api/system-states/${system.id}`, { data: { value: 58 } });

  // When the GM opens the undo from the header
  await page.getByRole('button', { name: 'Undo: Ambush at the relay' }).click();
  const dialog = page.getByRole('dialog', { name: 'Undo: Ambush at the relay' });

  // Then it says what goes back, what changed since and what leaves the log
  await expect(dialog.getByRole('row', { name: /Test Shutters/ })).toContainText(/Changed since: was \w+ 50%.*58%.*90%/);
  await expect(dialog.getByText('Raiders off the port bow')).toBeVisible();

  await dialog.getByRole('button', { name: 'Undo scenario' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Scenario undone: Ambush at the relay')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo: Ambush at the relay' })).toHaveCount(0);
  expect(await condition()).toBe(before);
  expect((await (await request.get(`/api/system-states/${system.id}`)).json()).value).toBe(90);

  // And the next run waits for the GM: its undo doesn't open by itself
  await request.post(`/api/scenarios/${scenario.id}/execute`);
  await expect(page.getByRole('button', { name: 'Undo: Ambush at the relay' })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const [again] = await (await request.get(`/api/scenarios/runs?ship_id=${shipId}`)).json();
  await request.post(`/api/scenarios/runs/${again.id}/undo`);

  await request.delete(`/api/scenarios/${scenario.id}`);
  await request.delete(`/api/system-states/${system.id}`);
});

test('an earlier run can be undone on its own', async ({ page, request }) => {
  const shipId = await demoShip(request);
  const scenarios: { id: string }[] = [];
  for (const name of ['First strike', 'Second strike']) {
    const scenario = await (
      await request.post('/api/scenarios', {
        data: { ship_id: shipId, name, actions: [{ type: 'emit_event', data: { message: `${name} lands` } }] },
      })
    ).json();
    await request.post(`/api/scenarios/${scenario.id}/execute`);
    scenarios.push(scenario);
  }

  await page.goto(`/${shipId}/admin/timers`);
  await page.getByRole('button', { name: 'Undo: Second strike' }).click();
  await page.getByRole('button', { name: 'Earlier runs' }).click();
  await page.getByRole('button', { name: 'Undo First strike' }).click();
  await page.getByRole('button', { name: 'Undo scenario' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const log = await (await request.get(`/api/events?ship_id=${shipId}&limit=20`)).json();
  const messages = log.map((e: { message: string }) => e.message);
  expect(messages).toContain('Second strike lands');
  expect(messages).not.toContain('First strike lands');
  for (const { id } of scenarios) await request.delete(`/api/scenarios/${id}`);
});

test('the dashboard link to scenarios opens the scenarios page', async ({ page, request }) => {
  const shipId = await demoShip(request);
  await page.goto(`/${shipId}/admin`);
  await page.getByRole('link', { name: 'Manage', exact: true }).first().click();
  await expect(page).toHaveURL(`/${shipId}/admin/scenarios`);
  await expect(page.getByRole('heading', { name: 'Scenarios' }).first()).toBeVisible();
});
