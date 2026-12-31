import { test, expect, type APIRequestContext, type Page } from './console';

interface Widget { widget_type: string; height: number; config: Record<string, unknown>; bindings: Record<string, string> }

/** An empty console open in the panel editor, as the GM */
async function editor(page: Page, request: APIRequestContext, slug: string) {
  const shipId: string = (await (await request.get('/api/ships')).json())[0].id;
  const panel = await (await request.post('/api/panels', {
    data: { ship_id: shipId, name: slug, slug, station_group: 'admin', role_visibility: ['gm'] },
  })).json();
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.addInitScript(() => localStorage.setItem('starship-hud-role', 'gm'));
  return {
    shipId,
    panelId: panel.id as string,
    open: () => page.goto(`/${shipId}/admin/panel/${slug}`),
    widgets: async (): Promise<Widget[]> => (await (await request.get(`/api/panels/${panel.id}`)).json()).widgets,
    cleanUp: () => request.delete(`/api/panels/${panel.id}`),
  };
}

async function pick(page: Page, name: string) {
  await page.getByPlaceholder('Search widgets...').fill(name);
  await page.locator('.type-card', { has: page.getByText(name, { exact: true }) }).click();
}

const preview = (page: Page) => page.locator('.widget-live-preview');

test('adding a widget shows it with its settings, then creates exactly that', async ({ page, request }) => {
  const { open, widgets, cleanUp } = await editor(page, request, 'preview-add');
  await open();
  await page.getByRole('button', { name: '+ Add Widget' }).click();
  await pick(page, 'Health Bar');
  await expect(preview(page)).toContainText('Not linked');

  const system = page.locator('.modal-body select').first();
  const engines = await system.locator('option', { hasText: 'Main Engines' }).getAttribute('value');
  await system.selectOption(engines!);
  await expect(preview(page)).not.toContainText('Not linked');
  await expect(preview(page)).toContainText('Main Engines');

  await expect(preview(page).locator('.gauge-compact')).toHaveCount(0);
  await page.locator('.configure-field', { hasText: 'Height' }).locator('input').fill('3');
  await expect(preview(page).locator('.gauge-compact')).toBeVisible();
  await page.getByLabel('Segmented Display').check();

  await page.getByRole('button', { name: 'Create Widget' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const [created] = await widgets();
  expect(created).toMatchObject({ widget_type: 'health_bar', height: 3, bindings: { system_state_id: engines }, config: { segmented: true } });
  await cleanUp();
});

test('the settings preview follows unsaved changes, and cancel keeps the old ones', async ({ page, request }) => {
  const { panelId, open, widgets, cleanUp } = await editor(page, request, 'preview-settings');
  await request.post(`/api/panels/${panelId}/widgets`, {
    data: { panel_id: panelId, widget_type: 'title', x: 0, y: 0, width: 12, height: 3, config: { text: 'Before' }, bindings: {} },
  });
  await open();
  await page.locator('.widget-config-button').click();
  await expect(preview(page)).toContainText('Before');
  await page.locator('.modal-body input[value="Before"]').fill('After');
  await expect(preview(page)).toContainText('After');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.react-grid-item')).toContainText('Before');
  expect((await widgets())[0].config.text).toBe('Before');
  await cleanUp();
});

test('an image is chosen in the widget settings', async ({ page, request }) => {
  const pixel = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs=';
  await page.route('**/api/uploads/widget-assets*', (route) => route.fulfill({ json: [{ filename: 'chart.gif', image_url: pixel }] }));
  const { open, cleanUp } = await editor(page, request, 'preview-image');
  await open();
  await page.getByRole('button', { name: '+ Add Widget' }).click();
  await pick(page, 'GIF Display');
  await expect(preview(page)).toContainText('NO IMAGE');
  await page.getByRole('button', { name: 'Choose Image' }).click();
  await page.getByTitle('chart.gif').click();
  await page.getByRole('button', { name: 'Use Selected' }).click();
  await expect(preview(page).locator('img')).toHaveAttribute('src', pixel);
  await cleanUp();
});

test('every widget type previews without failing or changing the ship', async ({ page, request }) => {
  test.setTimeout(60_000);
  const { open, cleanUp } = await editor(page, request, 'preview-all');
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('request', (r) => {
    if (r.method() !== 'GET') problems.push(`${r.method()} ${r.url()}`);
  });
  await open();
  await page.getByRole('button', { name: '+ Add Widget' }).click();
  await page.getByPlaceholder('Search widgets...').fill('a');
  await expect(page.locator('.type-card').first()).toBeVisible();
  const names = new Set<string>();
  for (const vowel of 'aeiou') {
    await page.getByPlaceholder('Search widgets...').fill(vowel);
    for (const name of await page.locator('.type-name').allTextContents()) names.add(name);
  }
  expect(names.size).toBeGreaterThan(30);
  for (const name of names) {
    await pick(page, name);
    await expect(preview(page).locator('.widget'), name).toBeVisible();
    await expect(page.getByText('Loading settings…')).toHaveCount(0);
    await expect(preview(page).locator('.widget-state--loading'), name).toHaveCount(0);
    await expect(preview(page).locator('.error-boundary, .widget-error'), name).toHaveCount(0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/all-${name.replace(/\W+/g, '-')}.png` });
    await page.getByRole('button', { name: 'Back' }).click();
    const back = page.getByRole('button', { name: 'Back' });
    if (await back.count()) await back.click();
  }
  expect(problems).toEqual([]);
  await cleanUp();
});

test('a click on Fire in the editor or the widget settings does not fire the weapon', async ({ page, request }) => {
  const { shipId, panelId, open, cleanUp } = await editor(page, request, 'preview-inert');
  const weapon = await (await request.post('/api/assets', {
    data: { ship_id: shipId, name: 'Test Lance', asset_type: 'laser', ammo_current: 5, ammo_max: 5, is_armed: true, is_ready: true },
  })).json();
  await request.post(`/api/panels/${panelId}/widgets`, {
    data: { panel_id: panelId, widget_type: 'asset_display', x: 0, y: 0, width: 12, height: 14, config: {}, bindings: { asset_id: weapon.id } },
  });
  const clickFire = async (place: string) => {
    const fire = page.locator(place).locator('button', { hasText: /^fire/i }).first();
    await expect(fire).toBeEnabled();
    await fire.scrollIntoViewIfNeeded();
    const box = (await fire.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(300);
    expect((await (await request.get(`/api/assets/${weapon.id}`)).json()).ammo_current, place).toBe(5);
  };
  await open();
  await clickFire('.react-grid-item');
  await page.locator('.widget-config-button').click();
  await clickFire('.widget-live-preview');
  await request.delete(`/api/assets/${weapon.id}`);
  await cleanUp();
});
