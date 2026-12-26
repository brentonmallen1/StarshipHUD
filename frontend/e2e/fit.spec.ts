import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

async function demoShip(request: APIRequestContext): Promise<string> {
  const ships = await (await request.get('/api/ships')).json();
  return ships[0].id;
}

const asRole = (page: Page, role: 'player' | 'gm') =>
  page.addInitScript((value) => localStorage.setItem('starship-hud-role', value), role);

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

for (const [width, height] of [[1920, 1080], [1366, 768]]) {
  test(`no demo console cuts off or scrolls its content at ${width}x${height}`, async ({ page, request }) => {
    await page.setViewportSize({ width, height });
    await asRole(page, 'player');
    const shipId = await demoShip(request);
    const panels: { slug: string; role_visibility: string[] }[] =
      await (await request.get(`/api/panels?ship_id=${shipId}`)).json();
    const consoles = panels.filter((panel) => panel.role_visibility.includes('player'));
    expect(consoles.length).toBeGreaterThan(5);
    for (const { slug } of consoles) {
      await page.goto(`/${shipId}/panel/${slug}`);
      await page.locator('.react-grid-item').first().waitFor();
      await page.waitForLoadState('load');
      await expect(page.locator('.widget-state--loading')).toHaveCount(0);
      // An empty widget cuts nothing off either: let the lazy ones draw first
      await page.waitForTimeout(300);
      await expect.poll(() => cutOff(page), { message: slug }).toEqual([]);
    }
  });
}

test('the crew list shows every demo crew member at once', async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await asRole(page, 'player');
  await page.goto(`/${await demoShip(request)}/panel/command`);
  await expect(page.locator('.crew-row:visible')).toHaveCount(6);
  await expect(page.locator('.crew-status-widget .paged-list__pager')).toHaveCount(0);
});

test('a long table turns pages, and shows every row once', async ({ page, request }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await asRole(page, 'player');
  await page.goto(`/${await demoShip(request)}/panel/operations`);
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

test('a transmission list opens on the newest message', async ({ page, request }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await asRole(page, 'player');
  await page.goto(`/${await demoShip(request)}/panel/comms`);
  const list = page.locator('.transmission-console-widget');
  await expect(list.locator('.paged-list__position')).toHaveText('2 / 2');
  await expect(list.locator('.transmission-list > *').last()).toBeVisible();
  await expect(list.locator('.transmission-list > *').first()).toBeHidden();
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
