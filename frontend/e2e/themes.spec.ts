import { test, expect, type Page } from './console';

const asGM = (page: Page) => page.addInitScript(() => localStorage.setItem('starship-hud-role', 'gm'));

test('in the amber theme, the radar range is readable and every row has its own pencil', async ({ page, request }) => {
  // Given the GM's view of a ship in amber, with a radar, a cargo table and the contacts side by side
  const ship = await (await request.post('/api/ships', { data: { name: 'Test Amber', starter: 'freighter' } })).json();
  await request.patch(`/api/ships/${ship.id}`, { data: { theme_preset: 'amber' } });
  const panel = await (await request.post('/api/panels', {
    data: { ship_id: ship.id, name: 'Amber', slug: 'amber', station_group: 'operations' },
  })).json();
  for (const [x, widget_type, config] of [
    [0, 'radar', {}],
    [8, 'data_table', { dataSource: 'cargo' }],
    [16, 'contact_tracker', {}],
  ] as const) {
    const made = await request.post(`/api/panels/${panel.id}/widgets`, {
      data: { panel_id: panel.id, widget_type, x, y: 0, width: 8, height: 14, config, bindings: {} },
    });
    expect(made.ok(), await made.text()).toBe(true);
  }
  await asGM(page);

  // When they open the console
  await page.goto(`/${ship.id}/panel/amber`);
  await expect(page.locator('html[data-theme=amber]')).toBeAttached();

  // Then the range stands on the header's colour, not on a fill of the text's own colour
  const range = page.getByTitle('Change range scale');
  await expect(range).toHaveCSS('box-shadow', 'none');

  // And each pencil is inside its row
  const rows = page.locator('.data-table tbody tr');
  await expect(rows.nth(1)).toBeVisible();
  for (const row of [rows.nth(0), rows.nth(1)]) {
    const line = (await row.boundingBox())!;
    const pencil = (await row.locator('.edit-button').boundingBox())!;
    expect(pencil.y).toBeGreaterThanOrEqual(line.y);
    expect(pencil.y + pencil.height).toBeLessThanOrEqual(line.y + line.height);
  }
  const contact = page.locator('.tracker-row').first();
  await contact.locator('.contact-name').click();
  const open = (await contact.boundingBox())!;
  const pencil = (await contact.locator('.edit-button').boundingBox())!;
  expect(pencil.y).toBeGreaterThan(open.y);
  expect(pencil.y + pencil.height).toBeLessThanOrEqual(open.y + open.height);
  await request.delete(`/api/ships/${ship.id}`);
});
