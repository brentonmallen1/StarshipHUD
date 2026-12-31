import { test, expect, type APIRequestContext, type Page } from './console';

async function demoShip(request: APIRequestContext): Promise<string> {
  const ships = await (await request.get('/api/ships')).json();
  return ships[0].id;
}

const asRole = (page: Page, role: 'player' | 'gm') =>
  page.addInitScript((value) => localStorage.setItem('starship-hud-role', value), role);

const gridScale = (page: Page) =>
  page.locator('.panel-grid-scaler').evaluate((el) => el.getBoundingClientRect().width / (el as HTMLElement).offsetWidth);

/** Everything inside a widget whose content is taller than its box */
const cutOff = (page: Page) =>
  page.locator('.react-grid-item').evaluateAll((items) =>
    items.flatMap((item) =>
      Array.from(item.querySelectorAll<HTMLElement>('*'))
        // 6 px: the dependency graph's glow reaches past its canvas
        .filter((el) => el.clientHeight > 0 && el.scrollHeight - el.clientHeight > 6)
        .filter((el) => getComputedStyle(el).overflowY !== 'visible')
        .map((el) => `${el.className}: ${el.scrollHeight} px in ${el.clientHeight}`),
    ),
  );

/** Opens each player console of a ship and checks that no widget cuts off or scrolls its content */
async function expectConsolesFit(page: Page, request: APIRequestContext, shipId: string): Promise<void> {
  const panels: { slug: string; role_visibility: string[] }[] =
    await (await request.get(`/api/panels?ship_id=${shipId}`)).json();
  const consoles = panels.filter((panel) => panel.role_visibility.includes('player'));
  expect(consoles.length).toBeGreaterThan(2);
  for (const { slug } of consoles) {
    await page.goto(`/${shipId}/panel/${slug}`);
    await page.locator('.react-grid-item').first().waitFor();
    await page.waitForLoadState('load');
    await expect(page.locator('.widget-state--loading')).toHaveCount(0);
    // An empty widget cuts nothing off either: let the lazy ones draw first
    await page.waitForTimeout(300);
    await expect.poll(() => cutOff(page), { message: slug }).toEqual([]);
  }
}

for (const [width, height] of [[1920, 1080], [1366, 768]]) {
  test(`no demo console cuts off or scrolls its content at ${width}x${height}`, async ({ page, request }) => {
    await page.setViewportSize({ width, height });
    await asRole(page, 'player');
    await expectConsolesFit(page, request, await demoShip(request));
  });

  for (const starter of ['freighter', 'corvette']) {
    test(`no ${starter} console cuts off or scrolls its content at ${width}x${height}`, async ({ page, request }) => {
      await page.setViewportSize({ width, height });
      await asRole(page, 'player');
      const ship = await (await request.post('/api/ships', { data: { name: `Test ${starter}`, starter } })).json();
      await expectConsolesFit(page, request, ship.id);
      if (width === 1366) expect(await gridScale(page)).toBeCloseTo(1, 2);
      await request.delete(`/api/ships/${ship.id}`);
    });
  }
}

test('the station consoles show at full size on a laptop', async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await asRole(page, 'player');
  const shipId = await demoShip(request);
  for (const slug of ['engineering', 'comms', 'operations', 'cargo', 'tactical']) {
    await page.goto(`/${shipId}/panel/${slug}`);
    await page.locator('.react-grid-item').first().waitFor();
    expect(await gridScale(page), slug).toBeCloseTo(1, 2);
  }
});

test('the panel editor warns about a layout that shrinks on a laptop', async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await asRole(page, 'gm');
  const shipId = await demoShip(request);
  const panel = await (await request.post('/api/panels', {
    data: { ship_id: shipId, name: 'Tall', slug: 'too-tall', station_group: 'operations' },
  })).json();
  const spacer = async (y: number, height: number) =>
    request.post(`/api/panels/${panel.id}/widgets`, {
      data: { panel_id: panel.id, widget_type: 'title', x: 0, y, width: 24, height, config: {}, bindings: {} },
    });
  await spacer(0, 21);
  await page.goto(`/${shipId}/admin/panel/too-tall`);
  await expect(page.locator('.edit-toolbar')).toBeVisible();
  await expect(page.locator('.react-grid-item')).toHaveCount(1);
  await expect(page.locator('.fit-warning')).toHaveCount(0);

  await spacer(21, 11);
  await page.reload();
  const warning = page.locator('.fit-warning');
  await expect(warning).toContainText('Remove 11 rows');
  const warned = Number((await warning.textContent())!.match(/(\d+)%/)![1]);

  await page.goto(`/${shipId}/panel/too-tall`);
  await page.locator('.react-grid-item').first().waitFor();
  expect(Math.floor((await gridScale(page)) * 100)).toBe(warned);
  await request.delete(`/api/panels/${panel.id}`);
});

test('the crew list shows every demo crew member at once', async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await asRole(page, 'player');
  await page.goto(`/${await demoShip(request)}/panel/command`);
  await expect(page.locator('.crew-row:visible')).toHaveCount(6);
  await expect(page.locator('.crew-status-widget .paged-list__pager')).toHaveCount(0);
});

test('a long table turns pages, and shows every row once', async ({ page, request }) => {
  // On a wider screen the rows wrap less, and with Linux's text widths all ten fit on one page
  await page.setViewportSize({ width: 1366, height: 768 });
  await asRole(page, 'player');
  await page.goto(`/${await demoShip(request)}/panel/cargo`);
  const table = page.locator('.data-table-widget');
  const visibleRows = () => table.locator('tbody tr:visible td:first-child').allTextContents();
  const next = table.getByRole('button', { name: 'Next page' });
  await expect(table.locator('.paged-list__position')).toHaveText(/^1 \/ [2-9]$/);
  const pages = Number((await table.locator('.paged-list__position').textContent())!.split('/')[1]);

  await expect(table.locator('.data-table-create-btn')).toHaveText(/^\+ New cargo$/i);
  const first = await visibleRows();
  const seen = [...first];
  for (let turned = 1; turned < pages; turned += 1) {
    await next.click();
    await expect(table.locator('.paged-list__position')).toHaveText(`${turned + 1} / ${pages}`);
    seen.push(...(await visibleRows()));
  }
  expect(seen).toEqual(await table.locator('tbody tr td:first-child').allTextContents());
  expect(new Set(seen).size).toBe(10);

  await next.click();
  await expect.poll(visibleRows).toEqual(first);
});

test('every posture can be reached from the smallest posture widget', async ({ page, request }) => {
  await asRole(page, 'gm');
  const shipId = await demoShip(request);
  await page.goto(`/${shipId}/panel/command`);
  await page.getByRole('button', { name: /condition green/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Set posture' });
  await expect(dialog.getByRole('button', { name: /^(green|yellow|red|gq|silent)/i })).toHaveCount(5);
  await dialog.getByRole('button', { name: /silent/i }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.posture-level')).toHaveText('SILENT');
  await page.getByRole('button', { name: /silent running/i }).click();
  await dialog.getByRole('button', { name: /^green/i }).click();
  await expect(page.locator('.posture-level')).toHaveText('GREEN');
});

test('a touched log entry does not hold back the entries that follow it', async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await asRole(page, 'player');
  const shipId = await demoShip(request);
  const report = (message: string) =>
    request.post('/api/events', { data: { ship_id: shipId, type: 'note', message, transmitted: true } });
  const panel = await (await request.post('/api/panels', {
    data: { ship_id: shipId, name: 'Log', slug: 'log-only', station_group: 'operations', role_visibility: ['player'] },
  })).json();
  await request.post(`/api/panels/${panel.id}/widgets`, {
    data: { panel_id: panel.id, widget_type: 'ship_log', x: 0, y: 0, width: 12, height: 8, config: {}, bindings: {} },
  });
  await report('Held entry');
  await page.goto(`/${shipId}/panel/log-only`);
  await page.getByText('Held entry').click();
  for (let i = 1; i <= 12; i += 1) await report(`Later entry ${i}`);
  await expect(page.getByText('Later entry 12')).toBeVisible();
  await expect(page.locator('.paged-list__position')).toHaveText(/^1 \//);
  await request.delete(`/api/panels/${panel.id}`);
});
