import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

const demoShip = async (request: APIRequestContext) => (await (await request.get('/api/ships')).json())[0];
const as = (page: Page, role: 'player' | 'gm') =>
  page.addInitScript((value) => localStorage.setItem('starship-hud-role', value), role);
const boot = (page: Page) => page.locator('.boot');
const consoleShown = (page: Page) => expect(page.locator('.react-grid-item').first()).toBeVisible();

test('a console opened in a new tab boots with the ship\'s own systems, then hands over', async ({ page, request }) => {
  const ship = await demoShip(request);
  const systems: { name: string }[] = await (await request.get(`/api/system-states?ship_id=${ship.id}`)).json();
  await as(page, 'player');
  await page.goto(`/${ship.id}/panel/command`);

  await expect(page.locator('.boot__name')).toHaveText(ship.name);
  const rows = await page.locator('.boot__row-name').allTextContents();
  expect(rows.sort()).toEqual(systems.map((s) => s.name).sort());

  await expect(boot(page)).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator('.boot-console')).toHaveCount(0);
  await consoleShown(page);

  await page.reload();
  await consoleShown(page);
  await expect(boot(page)).toHaveCount(0);
});

test('a tap or a key skips it, and changing console does not bring it back', async ({ page, request }) => {
  const { id } = await demoShip(request);
  await as(page, 'player');
  await page.goto(`/${id}/panels`);
  await expect(page.locator('.boot__name')).toBeVisible();
  await page.mouse.click(400, 300);
  await expect(boot(page)).toHaveCount(0, { timeout: 1000 });
  await page.goto(`/${id}/panel/command`);
  await consoleShown(page);
  await expect(boot(page)).toHaveCount(0);

  // Back through the ship list: this is entering the ship again
  await page.goto('/ships');
  const card = page.locator('.berth-node, .ship-card').filter({ visible: true }).first();
  await expect(card.or(boot(page)).first()).toBeVisible();
  if (!(await boot(page).isVisible())) await card.click();
  await expect(page.locator('.boot__name')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(boot(page)).toHaveCount(0, { timeout: 1000 });
});

test('a player with one ship goes straight in, without a glimpse of the ship list', async ({ page, request }) => {
  const { id } = await demoShip(request);
  // Other specs add ships, and this is about a player who has one
  await page.route('**/api/auth/my-ships', async (route) => {
    const ships: { ship_id: string }[] = await (await route.fetch()).json();
    await route.fulfill({ json: ships.filter((s) => s.ship_id === id) });
  });
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector('.berth-node')) document.documentElement.setAttribute('data-listed', '');
    }).observe(document, { childList: true, subtree: true });
  });
  await as(page, 'player');
  await page.goto('/ships');
  await expect(page.locator('.boot__name')).toBeVisible();
  await expect(page.locator('html[data-listed]')).toHaveCount(0);
});

test('it never plays for a GM, or on a device that asks for less motion', async ({ page, request }) => {
  const { id } = await demoShip(request);
  // Recorded from the first frame, so a boot-up that comes and goes still counts
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector('.boot')) document.documentElement.setAttribute('data-booted', '');
    }).observe(document, { childList: true, subtree: true });
  });
  const booted = page.locator('html[data-booted]');
  await as(page, 'gm');
  await page.goto(`/${id}/panel/command`);
  await consoleShown(page);
  await expect(booted).toHaveCount(0);

  await as(page, 'player');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/${id}/panel/command`);
  await consoleShown(page);
  await expect(booted).toHaveCount(0);
});

test('a server that does not answer cannot keep a player from the console', async ({ page, request }) => {
  const { id } = await demoShip(request);
  await as(page, 'player');
  await page.route('**/api/events?*limit=1&*', () => {});
  await page.goto(`/${id}/panel/command`);
  await expect(page.locator('.boot--waiting')).toBeVisible();
  await expect(boot(page)).toHaveCount(0, { timeout: 6000 });
  await consoleShown(page);
});

for (const [device, width, height] of [['phone', 390, 844], ['phone on its side', 844, 390], ['tablet', 820, 1180]] as const) {
  test(`everything it shows fits on a ${device}`, async ({ page, request }) => {
    const { id } = await demoShip(request);
    await page.setViewportSize({ width, height });
    await as(page, 'player');
    await page.goto(`/${id}/panel/command`);
    await expect(page.locator('.boot__line', { hasText: 'opening console' })).toBeAttached();
    // Hold the picture where the last line has printed and the view has settled
    const boxes = await page.evaluate(() => {
      document.getAnimations().forEach((a) => { a.pause(); a.currentTime = 5100; });
      return [...document.querySelectorAll('.boot__row, .boot__line, .boot__name')].map((el) => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        return { text: el.textContent, left, right, top, bottom };
      });
    });
    expect(boxes.length).toBeGreaterThan(8);
    expect(boxes.filter((b) => b.left < 0 || b.right > width || b.top < 0 || b.bottom > height)).toEqual([]);
  });
}
