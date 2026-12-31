import { test, expect, type APIRequestContext, type Page } from './console';

interface Panel { id: string; name: string; slug: string; role_visibility: string[] }

async function demo(request: APIRequestContext) {
  const { id } = (await (await request.get('/api/ships')).json())[0] as { id: string };
  const panels: Panel[] = await (await request.get(`/api/panels?ship_id=${id}`)).json();
  return { id, consoles: panels.filter((p) => p.role_visibility.includes('player')), panels };
}

const asGM = (page: Page) =>
  page.context().addInitScript(() => localStorage.setItem('starship-hud-role', 'gm'));

async function putOnViewscreen(page: Page, name: string) {
  await page.getByRole('row').filter({ has: page.getByText(name, { exact: true }) }).getByRole('button', { name: /more/i }).click();
  await page.getByRole('menuitem', { name: 'Put on viewscreen' }).click();
}

test('one window shows one console after another', async ({ page, request }) => {
  const { id, consoles: [first, second] } = await demo(request);
  await asGM(page);
  await page.goto(`/${id}/admin/panels`);

  const opened = page.waitForEvent('popup');
  await putOnViewscreen(page, first.name);
  const viewscreen = await opened;
  await expect(viewscreen).toHaveURL(`/${id}/viewscreen/${first.slug}`);
  await expect(viewscreen.locator('.widget-container').first()).toBeVisible();

  // A GM page that opens later finds the same window
  await page.reload();
  await putOnViewscreen(page, second.name);
  await expect(viewscreen).toHaveURL(`/${id}/viewscreen/${second.slug}`);
  expect(page.context().pages()).toHaveLength(2);

  // Once it is closed, the next one opens a window again
  await viewscreen.close({ runBeforeUnload: true });
  await expect.poll(() => page.context().pages().length).toBe(1);
  const reopened = page.waitForEvent('popup');
  await putOnViewscreen(page, first.name);
  await expect(await reopened).toHaveURL(`/${id}/viewscreen/${first.slug}`);
});

test('a viewscreen that crashed does not swallow every later click', async ({ page, request }) => {
  const { id, consoles: [first] } = await demo(request);
  await asGM(page);
  await page.goto(`/${id}/admin/panels`);
  await expect(page.getByRole('row').nth(1)).toBeVisible();
  // It said that it was open, and never that it closed
  await page.evaluate((ship) => new BroadcastChannel(`viewscreen-${ship}`).postMessage({ showing: 'x' }), id);
  await putOnViewscreen(page, first.name);
  const opened = page.waitForEvent('popup');
  await putOnViewscreen(page, first.name);
  const viewscreen = await opened;
  await expect(viewscreen.locator('.widget-container').first()).toBeVisible();

  // An open one answers, also when it shows that console already
  await putOnViewscreen(page, first.name);
  await putOnViewscreen(page, first.name);
  await viewscreen.evaluate(() => { document.title = 'same window'; });
  await putOnViewscreen(page, first.name);
  await expect(viewscreen).toHaveTitle('same window');
  expect(page.context().pages()).toHaveLength(2);
});

test('the viewscreen shows a GM only what players see', async ({ page, request }) => {
  const { id, consoles: [console] } = await demo(request);
  const secret = await (await request.post('/api/panels', {
    data: { ship_id: id, name: 'GM secrets', slug: 'gm-secrets', station_group: 'admin', role_visibility: ['gm'] },
  })).json() as Panel;
  try {
    await asGM(page);
    await page.goto(`/${id}/admin/panels`);
    await page.getByRole('row').filter({ hasText: 'GM secrets' }).getByRole('button', { name: /more/i }).click();
    await expect(page.getByRole('menuitem', { name: 'View' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Put on viewscreen' })).toHaveCount(0);

    // Typing its address doesn't help, and leads nowhere else
    await page.goto(`/${id}/viewscreen/gm-secrets`);
    await expect(page.getByText('No such console')).toBeVisible();
    await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);

    // Every request asks as a player, and no menu or edit button shows
    const headers: (string | undefined)[] = [];
    page.on('request', (r) => { if (r.resourceType() === 'fetch') headers.push(r.headers()['x-view-as']); });
    await page.goto(`/${id}/viewscreen/${console.slug}`);
    await expect(page.locator('.widget-container').first()).toBeVisible();
    expect(headers.length).toBeGreaterThan(3);
    expect(new Set(headers)).toEqual(new Set(['player']));
    await expect(page.locator('.edit-view-toggle')).toHaveCount(0);

    // Uploads send their own request, not the shared one
    const upload = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('widget-assets'));
    await page.evaluate(async (module) => {
      const { widgetAssetsApi } = await import(module);
      await widgetAssetsApi.upload(new File(['x'], 'x.txt')).catch(() => undefined);
    }, '/src/services/api.ts');
    expect((await upload).headers()['x-view-as']).toBe('player');
  } finally {
    await request.delete(`/api/panels/${secret.id}`);
  }
});

test('a ship that is gone never leads the viewscreen to the ship list', async ({ page }) => {
  await asGM(page);
  await page.goto('/gone/viewscreen/tactical');
  await expect(page.getByText('No signal')).toBeVisible();
  await expect(page).toHaveURL('/gone/viewscreen/tactical');
  await expect(page.getByRole('button')).toHaveCount(0);
});

test('every console works on the viewscreen with a player\'s rights', async ({ page, request }) => {
  const { id, consoles } = await demo(request);
  await asGM(page);
  const refused: string[] = [];
  page.on('response', (r) => { if (r.status() >= 400) refused.push(`${r.status()} ${r.url()}`); });
  expect(consoles.length).toBeGreaterThan(5);
  for (const { slug } of consoles) {
    await page.goto(`/${id}/viewscreen/${slug}`);
    await expect(page.locator('.widget-container').first()).toBeVisible();
    await page.waitForLoadState('load');
    await page.waitForTimeout(300);
  }
  expect(refused).toEqual([]);
});
