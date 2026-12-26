import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

async function openCommandConsole(page: Page, request: APIRequestContext): Promise<string> {
  const ships = await (await request.get('/api/ships')).json();
  await page.addInitScript(() => localStorage.setItem('starship-hud-role', 'player'));
  await page.goto(`/${ships[0].id}/panel/command`);
  await expect(page.locator('.react-grid-item').first()).toBeVisible();
  return ships[0].id;
}

/** What a player sees of the ship's condition, read from the rendered console. */
function consoleLook(page: Page) {
  return page.evaluate(() => {
    const layout = document.querySelector('.player-layout')!;
    const widget = document.querySelector('.react-grid-item .widget') ?? document.querySelector('.widget')!;
    const token = (name: string) => getComputedStyle(widget).getPropertyValue(name).trim();
    return {
      edgeLight: getComputedStyle(layout, '::after').boxShadow,
      panelColor: getComputedStyle(widget).backgroundColor,
      accent: token('--color-accent-cyan'),
      statusCritical: token('--color-critical'),
      statusOptimal: token('--color-optimal'),
    };
  });
}

const setCondition = (request: APIRequestContext, shipId: string, posture: string) =>
  request.patch(`/api/ships/${shipId}/posture?posture=${posture}`);

test.afterEach(async ({ request }) => {
  const ships = await (await request.get('/api/ships')).json();
  await setCondition(request, ships[0].id, 'green');
});

test('red alert changes the whole player console live, but not status colours', async ({ page, request }) => {
  // Given a player console at condition green
  const shipId = await openCommandConsole(page, request);
  await setCondition(request, shipId, 'green');
  await expect(page.locator('.condition-band')).toHaveCount(0);
  const green = await consoleLook(page);
  expect(green.edgeLight).toBe('none');

  // When the GM sets condition red
  await setCondition(request, shipId, 'red');
  await expect(page.locator('.condition-band')).toContainText('Condition Red', { timeout: 8000 });

  // Then the edge lights, panels and accent all change, and status colours stay
  const red = await consoleLook(page);
  expect(red.edgeLight).toContain('inset');
  expect(red.panelColor).not.toBe(green.panelColor);
  expect(red.accent).not.toBe(green.accent);
  expect(red.statusCritical).toBe(green.statusCritical);
  expect(red.statusOptimal).toBe(green.statusOptimal);
});

for (const [posture, label] of [
  ['yellow', 'Condition Yellow'],
  ['red', 'Condition Red'],
  ['general_quarters', 'General Quarters'],
  ['silent_running', 'Silent Running'],
]) {
  test(`${label} is named on the console and the panel still fits`, async ({ page, request }) => {
    const shipId = await openCommandConsole(page, request);
    await setCondition(request, shipId, posture);

    const band = page.locator('.condition-band');
    await expect(band).toContainText(label, { timeout: 8000 });

    // The band takes space from the panel, which must shrink instead of scrolling or sliding under it
    await expect(async () => {
      const [bandBox, container, grid] = await Promise.all([
        band.boundingBox(),
        page.locator('.panel-grid-container').boundingBox(),
        page.locator('.panel-grid').boundingBox(),
      ]);
      expect(grid!.y).toBeGreaterThanOrEqual(bandBox!.y + bandBox!.height);
      expect(grid!.y + grid!.height).toBeLessThanOrEqual(container!.y + container!.height + 1);
      expect(container!.y + container!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    }).toPass({ timeout: 3000 });
  });
}
