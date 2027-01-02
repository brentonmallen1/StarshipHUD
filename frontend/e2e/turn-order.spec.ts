import { test, expect, type APIRequestContext, type Page } from './console';

const asRole = (page: Page, role: 'player' | 'gm') =>
  page.addInitScript((value) => localStorage.setItem('starship-hud-role', value), role);

/** A ship of its own, so that the turn order never shows up in another test */
async function shipWithTurns(request: APIRequestContext, names: string[], active = true): Promise<string> {
  const ship = await (await request.post('/api/ships', { data: { name: `Turns ${Date.now()}`, starter: 'corvette' } })).json();
  if (names.length > 0) {
    const entries = names.map((name) => ({ name, side: name.startsWith('Raider') ? 'hostile' : 'friendly' }));
    expect((await request.post(`/api/turn-order/${ship.id}/entries`, { data: { entries } })).ok()).toBe(true);
    await request.patch(`/api/turn-order/${ship.id}`, { data: { active } });
  }
  return ship.id;
}

async function nextTurn(request: APIRequestContext, shipId: string): Promise<void> {
  const { current_id, round } = await (await request.get(`/api/turn-order/${shipId}`)).json();
  await request.post(`/api/turn-order/${shipId}/next`, { data: { current_id, round } });
}

async function openConsole(page: Page, request: APIRequestContext, shipId: string, root = 'panel'): Promise<void> {
  const panels: { slug: string; role_visibility: string[] }[] =
    await (await request.get(`/api/panels?ship_id=${shipId}`)).json();
  await page.goto(`/${shipId}/${root}/${panels.find((panel) => panel.role_visibility.includes('player'))!.slug}`);
  await page.locator('.react-grid-item').first().waitFor();
}

const tab = (page: Page) => page.locator('.turn-tab__tab');

test('the tab tells a player when they are on deck and when it is their turn', async ({ page, request }) => {
  const shipId = await shipWithTurns(request, ['Pilot', 'Raider', 'Gunner']);
  await asRole(page, 'player');
  await openConsole(page, request, shipId);
  await expect(tab(page)).toContainText('Turn order');
  const grid = page.locator('.panel-grid-scaler');
  const before = await grid.boundingBox();

  await tab(page).click();
  await page.getByRole('button', { name: 'Who are you?' }).click();
  await page.getByRole('button', { name: 'Gunner' }).click();
  await expect(page.locator('.turn-tab__until')).toHaveText('You: in 2');
  expect(await grid.boundingBox()).toEqual(before);

  await tab(page).click();
  await expect(page.locator('.turn-tab__panel')).toHaveCount(0);
  await nextTurn(request, shipId);
  await expect(tab(page)).toContainText('On deck');
  await nextTurn(request, shipId);
  await expect(tab(page)).toContainText('Your turn');
  await page.reload();
  await expect(tab(page)).toContainText('Your turn');

  await request.patch(`/api/turn-order/${shipId}`, { data: { active: false } });
  await expect(tab(page)).toHaveCount(0);
  await request.delete(`/api/ships/${shipId}`);
});

test('the viewscreen shows the lineup but belongs to no one', async ({ page, request }) => {
  const shipId = await shipWithTurns(request, ['Pilot', 'Raider']);
  await openConsole(page, request, shipId, 'viewscreen');
  await page.evaluate((id) => localStorage.setItem(`turn-name:${id}`, 'Pilot'), shipId);
  await page.reload();
  await expect(tab(page)).toContainText('Turn order');
  await tab(page).click();
  await page.getByRole('button', { name: 'Show the lineup' }).click();
  await expect(page.locator('.turn-tab__entry')).toHaveText([/Pilot\s*Now$/, /Raider\s*Next$/]);
  await expect(page.locator('button.turn-tab__entry')).toHaveCount(0);
  await request.delete(`/api/ships/${shipId}`);
});

test('a long lineup opens at the one who acts and turns pages on a phone', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const shipId = await shipWithTurns(request, Array.from({ length: 24 }, (_, i) => `Fighter ${i + 1}`));
  for (let i = 0; i < 11; i++) await nextTurn(request, shipId);
  await asRole(page, 'player');
  await openConsole(page, request, shipId);
  await tab(page).click();
  await page.getByRole('button', { name: 'Show the lineup' }).click();
  await expect(page.locator('.turn-tab__pages')).toContainText('2 / 3');
  await expect(page.getByRole('button', { name: /Fighter 12/ })).toBeInViewport();
  await page.locator('.turn-tab__pages').getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByRole('button', { name: /Fighter 24/ })).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator('.turn-tab__entry').last()).toBeInViewport({ ratio: 1 });
  await request.delete(`/api/ships/${shipId}`);
});

test('the GM page adds people, runs the turns and hides someone', async ({ page, request }) => {
  const shipId = await shipWithTurns(request, []);
  const [member] = await (await request.get(`/api/crew?ship_id=${shipId}`)).json();
  await asRole(page, 'gm');
  await page.goto(`/${shipId}/admin/turn-order`);
  await expect(page.getByText('Nobody is in the turn order.')).toBeVisible();

  await page.getByRole('button', { name: '+ Add' }).click();
  await page.getByRole('checkbox', { name: new RegExp(member.name) }).check();
  await page.getByRole('textbox', { name: 'Name' }).fill('Raider 1');
  await page.getByRole('button', { name: 'One more' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Raider 2');
  await page.getByRole('button', { name: 'Add 3' }).click();
  const row = (name: string) => page.getByRole('row', { name: new RegExp(name) });
  await expect(page.locator('tbody tr')).toHaveCount(3);

  await page.getByRole('button', { name: 'Activate turn mode' }).click();
  await expect(row(member.name)).toContainText('Now');
  await page.getByRole('button', { name: 'Next turn' }).click();
  await expect(row('Raider 1')).toContainText('Now');
  await expect(row(member.name)).toContainText('Done');

  await row('Raider 2').getByRole('button', { name: 'Hide' }).click();
  await expect(row('Raider 2').getByRole('button', { name: 'Show' })).toBeVisible();
  const seen = await (await request.get(`/api/turn-order/${shipId}?visible_only=true`)).json();
  expect(seen.entries.map((entry: { name: string }) => entry.name)).toEqual([member.name, 'Raider 1']);

  await page.getByRole('button', { name: 'Move Raider 2' }).focus();
  // Each step is announced, and the next key counts only after that
  const said = page.locator('[id^=DndLiveRegion]');
  await page.keyboard.press('Space');
  await expect(said).toContainText('Raider 2 is at place 3');
  await page.keyboard.press('ArrowUp');
  await expect(said).toContainText('Raider 2 is at place 2');
  await page.keyboard.press('Space');
  await expect(page.locator('tbody tr').nth(1)).toContainText('Raider 2');
  await expect(row('Raider 1')).toContainText('Now');

  await page.getByRole('button', { name: 'More actions for the turn order' }).click();
  await page.getByRole('menuitem', { name: 'Remove all' }).click();
  await page.getByRole('button', { name: 'Confirm Remove all' }).click();
  await expect(page.getByText('Nobody is in the turn order.')).toBeVisible();
  await request.delete(`/api/ships/${shipId}`);
});

test('the widget runs the turns for a GM and only shows them to a player', async ({ page, request }) => {
  const shipId = await shipWithTurns(request, ['Pilot', 'Raider', 'Gunner', 'Medic', 'Captain', 'Android']);
  const panel = await (await request.post('/api/panels', {
    data: { ship_id: shipId, name: 'Fight', slug: 'fight', station_group: 'tactical', role_visibility: ['player', 'gm'] },
  })).json();
  await request.post(`/api/panels/${panel.id}/widgets`, {
    data: { panel_id: panel.id, widget_type: 'turn_order', x: 0, y: 0, width: 8, height: 9, config: {}, bindings: {} },
  });
  await asRole(page, 'gm');
  await page.goto(`/${shipId}/panel/fight`);
  const widget = page.locator('.turn-order');
  await widget.getByRole('button', { name: 'Next turn' }).click();
  await expect(widget.locator('.turn-order__row--now')).toContainText('Raider');
  // The list turns to the page of whoever acts
  for (let i = 0; i < 4; i++) await nextTurn(request, shipId);
  await expect(widget.locator('.turn-order__row--now')).toContainText('Android');
  await expect(widget.locator('.turn-order__row--now')).toBeVisible();
  await widget.getByRole('button', { name: 'Add to the turn order' }).click();
  await expect(page.getByRole('dialog', { name: 'Add to the turn order' })).toBeVisible();

  await asRole(page, 'player');
  await page.goto(`/${shipId}/panel/fight`);
  await expect(widget.locator('.turn-order__acting')).toContainText('Android');
  await expect(widget.locator('.turn-order__row--now')).toBeVisible();
  await expect(widget.getByRole('button', { name: 'Next turn' })).toHaveCount(0);
  await request.delete(`/api/ships/${shipId}`);
});

test('the alert list and the turn bar close each other', async ({ page, request }) => {
  const shipId = await shipWithTurns(request, ['Pilot', 'Raider']);
  await request.post('/api/events', {
    data: { ship_id: shipId, type: 'alert', severity: 'critical', message: 'Hull breach', data: { ship_wide: true }, transmitted: true },
  });
  await asRole(page, 'player');
  await openConsole(page, request, shipId);
  await page.locator('.alert-ticker-header').click();
  await expect(page.locator('.alert-ticker-list')).toBeVisible();
  await tab(page).click();
  await expect(page.locator('.turn-tab__panel')).toBeVisible();
  await expect(page.locator('.alert-ticker-list')).toHaveCount(0);
  await page.locator('.alert-ticker-header').click();
  await expect(page.locator('.turn-tab__panel')).toHaveCount(0);
  await request.delete(`/api/ships/${shipId}`);
});

test('two radar contacts with one name can both be added', async ({ page, request }) => {
  const shipId = await shipWithTurns(request, []);
  for (const visible of [true, false]) {
    await request.post('/api/sensor-contacts', { data: { ship_id: shipId, label: 'Twin', confidence: 50, threat_level: 'hostile', visible } });
  }
  await asRole(page, 'gm');
  await page.goto(`/${shipId}/admin/turn-order`);
  await page.getByRole('button', { name: '+ Add' }).click();
  await page.getByRole('checkbox', { name: /Twin Hidden/ }).check();
  await page.getByRole('button', { name: 'Add 1' }).click();
  await expect(page.getByRole('row', { name: /Twin/ }).getByRole('button', { name: 'Show' })).toBeVisible();
  await page.getByRole('button', { name: '+ Add' }).click();
  await expect(page.getByRole('checkbox', { name: /Twin/ })).toHaveCount(1);
  await request.delete(`/api/ships/${shipId}`);
});
