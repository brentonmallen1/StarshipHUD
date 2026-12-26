import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

async function demoShip(request: APIRequestContext): Promise<string> {
  const ships = await (await request.get('/api/ships')).json();
  return ships[0].id;
}

const asRole = (page: Page, role: 'player' | 'gm') =>
  page.addInitScript((value) => localStorage.setItem('starship-hud-role', value), role);

/** A throwaway console holding one widget; returns its URL. Delete the panel with `cleanUp`. */
async function consoleWith(request: APIRequestContext, widget: Record<string, unknown>) {
  const shipId = await demoShip(request);
  const created = await request.post('/api/panels', {
    data: { ship_id: shipId, name: 'Test Console', slug: `test-${widget.widget_type}`.replace('_', '-'), station_group: 'engineering' },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const panel = await created.json();
  const added = await request.post(`/api/panels/${panel.id}/widgets`, {
    data: { panel_id: panel.id, x: 0, y: 0, width: 10, height: 10, config: {}, bindings: {}, ...widget },
  });
  expect(added.ok(), await added.text()).toBe(true);
  return { url: `/${shipId}/panel/${panel.slug}`, cleanUp: () => request.delete(`/api/panels/${panel.id}`) };
}

test('a dialog keeps focus inside and gives it back when it closes', async ({ page, request }) => {
  await asRole(page, 'gm');
  await page.goto(`/${await demoShip(request)}/admin/systems`);
  const opener = page.getByRole('button', { name: /add system/i }).first();
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Add System' });
  await expect(dialog.getByLabel('Name')).toBeFocused();

  // "Add System" at the end is disabled until there is a name, so Cancel is the last stop
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.locator('.modal-close')).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test('Escape closes the dialog on top and leaves the one below open', async ({ page, request }) => {
  await asRole(page, 'gm');
  await page.goto(`/${await demoShip(request)}/admin/scenarios`);
  await page.getByRole('button', { name: /new scenario/i }).click();
  await page.getByRole('button', { name: /add action/i }).click();
  await page.locator('.action-row select').first().selectOption('play_audio');
  await page.locator('.audio-select-row button').first().click();
  await expect(page.getByRole('dialog')).toHaveCount(2);
  await expect(page.getByRole('dialog', { name: 'Select Audio' }).locator(':focus')).toHaveCount(1);

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page.locator('.audio-select-row button').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the minus button is easy to see before it is touched', async ({ page, request }) => {
  const shipId = await demoShip(request);
  const systems = await (await request.get(`/api/system-states?ship_id=${shipId}`)).json();
  for (const widget_type of ['health_bar', 'number_display']) {
    const { url, cleanUp } = await consoleWith(request, { widget_type, bindings: { system_state_id: systems[0].id } });
    await asRole(page, 'player');
    await page.goto(url);
    const minus = page.locator('.react-grid-item').getByRole('button', { name: /decrease|−/i });
    await expect(minus).toBeEnabled();
    // The opacity of everything around the button multiplies into what the eye gets.
    // Polled, because the console fades in.
    const opacity = () => minus.evaluate((el) => {
      let product = 1;
      for (let node: Element | null = el; node; node = node.parentElement) product *= Number(getComputedStyle(node).opacity);
      return product;
    });
    await expect.poll(opacity, { message: widget_type, timeout: 3000 }).toBeGreaterThan(0.9);
    await cleanUp();
  }
});

test('notes are readable, and nothing comes from another site', async ({ page, request }) => {
  const { url, cleanUp } = await consoleWith(request, { widget_type: 'notes', config: { content: '**Reactor** log' } });
  await asRole(page, 'gm');
  const outside: string[] = [];
  page.on('request', (r) => {
    const { protocol, hostname } = new URL(r.url());
    if (protocol.startsWith('http') && hostname !== '127.0.0.1') outside.push(r.url());
  });
  await page.goto(url);
  await expect(page.locator('.notes-widget__markdown strong')).toHaveText('Reactor');
  expect(outside).toEqual([]);

  const loaded = await page.evaluate(async () => {
    const families = ['Antonio', 'Fira Code', 'JetBrains Mono', 'Orbitron', 'Science Gothic', 'Share Tech Mono', 'Space Grotesk', 'VT323'];
    const faces = await Promise.all(families.map((family) => document.fonts.load(`16px "${family}"`, 'A')));
    return families.filter((_, i) => faces[i].some((face) => face.status === 'loaded')).length;
  });
  expect(loaded).toBe(8);
  await cleanUp();
});
