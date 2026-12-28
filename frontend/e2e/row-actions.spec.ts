import { test, expect, type APIRequestContext, type Page } from './console';

async function open(page: Page, request: APIRequestContext, path: string): Promise<string> {
  const shipId = (await (await request.get('/api/ships')).json())[0].id;
  await page.addInitScript(() => localStorage.setItem('starship-hud-role', 'gm'));
  await page.goto(`/${shipId}/admin/${path}`);
  return shipId;
}

test('the menu works with the keyboard and gives the focus back', async ({ page, request }) => {
  await open(page, request, 'scenarios');
  const more = page.getByRole('button', { name: 'More actions for Red Alert' });
  const item = (name: string) => page.getByRole('menuitem', { name });

  await more.press('Enter');
  await expect(item('Edit')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(item('Copy')).toBeFocused();
  await page.keyboard.press('End');
  await expect(item('Delete')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(item('Edit')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(more).toBeFocused();

  // A dialog opened from the menu returns the focus to the button too
  await more.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(more).toBeFocused();
});

test('a click on the button or elsewhere closes the menu', async ({ page, request }) => {
  await open(page, request, 'scenarios');
  const more = page.getByRole('button', { name: 'More actions for Red Alert' });

  for (const elsewhere of [more, page.getByRole('heading', { name: 'Scenarios' })]) {
    await more.click();
    await expect(page.getByRole('menu')).toBeVisible();
    await elsewhere.click();
    await expect(page.getByRole('menu')).toHaveCount(0);
  }
});

test('delete asks first', async ({ page, request }) => {
  const shipId = await open(page, request, 'scenarios');
  await request.post('/api/scenarios', { data: { ship_id: shipId, name: 'Throwaway', actions: [] } });
  await page.reload();
  const card = page.locator('.scenario-card', { hasText: 'Throwaway' });
  const more = card.getByRole('button', { name: 'More actions' });

  await more.click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(card.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await card.getByRole('button', { name: 'Cancel' }).click();
  await expect(more).toBeFocused();

  await more.click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await card.getByRole('button', { name: 'Confirm Delete' }).click();
  await expect(card).toHaveCount(0);
});

test('a double click on the confirmation does not reach the buttons under it', async ({ page, request }) => {
  const shipId = await open(page, request, 'scenarios');
  await request.post('/api/scenarios', { data: { ship_id: shipId, name: 'Throwaway', actions: [] } });
  await page.reload();
  const requests: string[] = [];
  page.on('request', (r) => {
    if (r.method() !== 'GET') requests.push(`${r.method()} ${new URL(r.url()).pathname.split('/').pop()}`);
  });
  // Slow and then failing, the worst case: the row stays
  await page.route('**/api/scenarios/*', async (route) => {
    if (route.request().method() !== 'DELETE') return route.fallback();
    await new Promise((done) => setTimeout(done, 500));
    await route.fulfill({ status: 500, json: { detail: 'No' } });
  });
  const card = page.locator('.scenario-card', { hasText: 'Throwaway' });
  await card.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const box = (await card.getByRole('button', { name: 'Confirm Delete' }).boundingBox())!;
  // Its right end, where Execute was
  await page.mouse.dblclick(box.x + box.width - 5, box.y + box.height / 2);

  await expect(card.getByRole('button', { name: 'Confirm Delete' })).toBeDisabled();
  await expect(card.getByRole('button', { name: 'More actions' })).toBeFocused();
  expect(requests).toHaveLength(1);
  expect(requests[0]).toContain('DELETE');

  // The focus stays where the GM went while the delete was failing
  await card.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await card.getByRole('button', { name: 'Confirm Delete' }).click();
  const search = page.getByPlaceholder('Search scenarios...');
  await search.focus();
  await expect(card.getByRole('button', { name: 'More actions' })).toBeVisible();
  await expect(search).toBeFocused();

  await page.unroute('**/api/scenarios/*');
  const scenarios = await (await request.get(`/api/scenarios?ship_id=${shipId}`)).json();
  await request.delete(`/api/scenarios/${scenarios.find((s: { name: string }) => s.name === 'Throwaway').id}`);
});

test('the menu follows its row when another one arrives above', async ({ page, request }) => {
  const shipId = await open(page, request, 'alerts');
  const add = (message: string) =>
    request.post('/api/events', { data: { ship_id: shipId, type: 'alert', severity: 'info', message, transmitted: false } });
  const older = `Older alert ${Date.now()}`;
  await add(older);
  await page.getByRole('button', { name: 'Alerts (' }).click();
  const more = page.getByRole('button', { name: `More actions for ${older}` });
  await more.click();
  const before = (await more.boundingBox())!;

  const newer = `Newer alert ${Date.now()}`;
  await add(newer);
  await expect(page.getByText(newer)).toBeVisible();

  const after = (await more.boundingBox())!;
  expect(after.y).toBeGreaterThan(before.y);
  expect((await page.getByRole('menu').boundingBox())!.y).toBeCloseTo(after.y + after.height, 0);
});

test('the menu stays open and follows its button when the page scrolls', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 400 });
  await open(page, request, 'systems');
  const more = page.getByRole('button', { name: 'More actions' }).nth(2);
  await more.click();
  const before = (await more.boundingBox())!;

  await page.mouse.move(300, 300);
  await page.mouse.wheel(0, 60);
  await expect.poll(async () => (await more.boundingBox())!.y).toBeLessThan(before.y);

  await expect
    .poll(async () => {
      const [menu, button] = [(await page.getByRole('menu').boundingBox())!, (await more.boundingBox())!];
      const gap = menu.y < button.y ? button.y - menu.y - menu.height : menu.y - button.y - button.height;
      return Math.abs(gap);
    })
    .toBeLessThan(1);
});

test('the menu closes when its row scrolls out of the table', async ({ page, request }) => {
  const shipId = await open(page, request, 'alerts');
  for (let i = 0; i < 15; i++) {
    await request.post('/api/events', {
      data: { ship_id: shipId, type: 'alert', severity: 'info', message: `Filler ${i}`, transmitted: false },
    });
  }
  await page.getByRole('button', { name: 'Alerts (' }).click();
  await page.locator('.row-actions__more').first().click();
  await expect(page.getByRole('menu')).toBeVisible();

  const table = page.locator('.admin-table-scrollable');
  await table.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await expect(page.getByRole('menu')).toHaveCount(0);
});

const PAGES = [
  'panels', 'scenarios', 'transmissions', 'timers', 'alerts', 'ships', 'contacts', 'systems', 'crew', 'cargo', 'assets',
  'media', 'users',
];

/** What the demo ship lacks. Accounts and uploads are answered here, because the test server has sign-in off. */
async function fillEmptyPages(page: Page, request: APIRequestContext, shipId: string) {
  await request.post('/api/events', {
    data: { ship_id: shipId, type: 'alert', severity: 'warning', message: 'Row actions alert', transmitted: false },
  });
  const user = (id: string, role: string) => ({
    id, username: id, display_name: id, role, is_active: true, must_change_password: false, created_at: '', updated_at: '',
  });
  const answers: Record<string, unknown> = {
    'auth/status': { auth_enabled: true },
    'auth/me': user('admin', 'admin'),
    users: [user('admin', 'admin'), user('player', 'player')],
    'uploads/widget-assets': [
      { filename: 'map.png', url: '/map.png', type: 'image' },
      { filename: 'hum.mp3', url: '/hum.mp3', type: 'audio' },
    ],
  };
  for (const [path, json] of Object.entries(answers)) {
    await page.route(`**/api/${path}`, (route) => route.fulfill({ json }));
  }
}

test('on every page the buttons line up and nothing cuts off the menu', async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const shipId = await open(page, request, 'panels');
  await fillEmptyPages(page, request, shipId);
  for (const path of PAGES) {
    await page.goto(`/${shipId}/admin/${path}`);
    if (path === 'alerts') await page.getByRole('button', { name: 'Alerts (' }).click(); // starts folded up
    const more = page.locator('.row-actions__more');
    await expect(more.first(), path).toBeVisible();

    const uneven = await page.locator('.row-actions').evaluateAll((rows) =>
      rows.filter((row) => {
        const boxes = [...row.querySelectorAll('.btn')].map((button) => button.getBoundingClientRect());
        return new Set(boxes.map((box) => `${box.top} ${box.height}`)).size > 1;
      }).length,
    );
    expect(uneven, path).toBe(0);

    // The last one, where a table that scrolls or the window ends right below
    await more.last().scrollIntoViewIfNeeded();
    await more.last().click();
    const hidden = await page.getByRole('menuitem').evaluateAll((items) =>
      items.filter((item) => {
        const box = item.getBoundingClientRect();
        return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) !== item;
      }).length,
    );
    expect(hidden, path).toBe(0);
    await page.keyboard.press('Escape');
  }
});

test('the buttons fit a media card at any window width', async ({ page, request }) => {
  const shipId = await open(page, request, 'panels');
  await fillEmptyPages(page, request, shipId);
  await page.goto(`/${shipId}/admin/media`);
  const card = page.locator('.media-card', { hasText: 'map.png' });
  await expect(card).toBeVisible();
  for (const width of [390, 768, 1280, 1366, 1440, 1920]) {
    await page.setViewportSize({ width, height: 768 });
    const space = await card.locator('.row-actions').evaluate((row) => row.clientWidth - row.scrollWidth);
    expect(space, `${width}`).toBe(0); // scrollWidth is larger when a button sticks out
  }
});
