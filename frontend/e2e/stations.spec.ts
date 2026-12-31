import { test, expect, type Page } from './console';

/** The circles turn into place, so poll it. The circles' distance to the nearest edge of the space below the top strip, and to each other, in pixels */
const room = (page: Page, ring: string, core: string) =>
  page.evaluate(([ringSelector, coreSelector]) => {
    const circles = [...document.querySelectorAll(`${ringSelector}, ${coreSelector}`)].map((el) => {
      const box = el.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2, r: box.width / 2 };
    });
    const space = document.querySelector('#main-content')!.getBoundingClientRect();
    const edge = circles.map(({ x, y, r }) => Math.min(x - r - space.left, y - r - space.top, space.right - x - r, space.bottom - y - r));
    const between = circles.flatMap((a, i) => circles.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r));
    return { count: circles.length, edge: Math.min(...edge), between: Math.min(...between) };
  }, [ring, core]);

for (const [width, height, posture] of [
  [1366, 768, 'green'],
  [1366, 600, 'green'],
  [1366, 541, 'red'],
] as const) {
  test(`every station and console circle is in view at ${width}x${height} in condition ${posture}`, async ({ page, request }) => {
    const [ship] = await (await request.get('/api/ships')).json();
    await request.patch(`/api/ships/${ship.id}/posture?posture=${posture}`);
    await page.setViewportSize({ width, height });
    await page.addInitScript(() => localStorage.setItem('starship-hud-role', 'player'));
    await page.goto(`/${ship.id}/panels`);
    await expect(page.locator('.station-node').first()).toBeVisible();
    for (const [ring, core] of [['.station-node', '.ship-core'], ['.panel-ring-node', '.station-core']]) {
      if (ring === '.panel-ring-node') await page.locator('.station-node:has(.station-count:not(:text-is("1")))').first().click();
      await expect(page.locator(ring).first()).toBeVisible();
      await expect.poll(async () => (await room(page, ring, core)).edge, { message: `${ring} to the edge` }).toBeGreaterThan(4);
      await expect.poll(async () => (await room(page, ring, core)).between, { message: `${ring} to its neighbour` }).toBeGreaterThan(4);
      expect((await room(page, ring, core)).count).toBeGreaterThan(2);
    }
    await request.patch(`/api/ships/${ship.id}/posture?posture=green`);
  });
}

test('a phone held sideways gets the list of stations', async ({ page, request }) => {
  const [ship] = await (await request.get('/api/ships')).json();
  await page.setViewportSize({ width: 932, height: 380 });
  await page.addInitScript(() => localStorage.setItem('starship-hud-role', 'player'));
  await page.goto(`/${ship.id}/panels`);
  const last = page.locator('.accordion-section').last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.radial-container')).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Your name' })).toHaveCount(1);
  await page.locator('.mobile-ship-name').scrollIntoViewIfNeeded();
  await expect(page.locator('.mobile-ship-name')).toBeInViewport({ ratio: 1 });
  await last.click();
  await expect(page).toHaveURL(/\/panel\//);
});
