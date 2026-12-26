import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

async function demoShip(request: APIRequestContext) {
  return (await (await request.get('/api/ships')).json())[0] as { id: string; name: string };
}

const asRole = (page: Page, role: 'player' | 'gm') =>
  page.addInitScript((value) => localStorage.setItem('starship-hud-role', value), role);

const notice = (page: Page) => page.getByText('SIGNAL LOST');

for (const [role, path] of [['player', 'panel/tactical'], ['gm', 'admin/systems']] as const) {
  test(`a ${role} is told when the network drops, and when it is back`, async ({ page, context, request }) => {
    const { id } = await demoShip(request);
    const panels = await (await request.get(`/api/panels?ship_id=${id}`)).json();
    await asRole(page, role);
    await page.goto(`/${id}/${role === 'player' ? `panel/${panels[0].slug}` : path}`);
    await expect(page.locator('#main-content')).toBeVisible();
    await expect(notice(page)).toHaveCount(0);

    await context.setOffline(true);
    await expect(notice(page)).toBeInViewport({ timeout: 10_000 });
    await context.setOffline(false);
    await expect(notice(page)).toHaveCount(0, { timeout: 10_000 });
  });
}

test('live updates resume after the server answers with an error', async ({ page, request }) => {
  const { id } = await demoShip(request);
  let streams = 0;
  // What the proxy sends while the backend restarts; the browser gives up on it for good
  await page.route('**/api/live/**', (route) =>
    ++streams <= 1 ? route.fulfill({ status: 502, body: 'Bad gateway' }) : route.fallback()
  );
  await asRole(page, 'player');
  await page.goto(`/${id}/panels`);
  await expect.poll(() => streams, { timeout: 10_000 }).toBeGreaterThan(1);
});
