import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

interface Asset { id: string; name: string }

async function setUp(page: Page, request: APIRequestContext) {
  const shipId: string = (await (await request.get('/api/ships')).json())[0].id;
  const assets: Asset[] = await (await request.get(`/api/assets?ship_id=${shipId}`)).json();
  await page.addInitScript(() => localStorage.setItem('starship-hud-role', 'player'));
  await page.setViewportSize({ width: 1366, height: 768 });
  return { shipId, assets, lance: assets.find((a) => a.name === 'Plasma Lance Alpha')! };
}

test('the tactical console fits a laptop at full size with readable text', async ({ page, request }) => {
  const { shipId } = await setUp(page, request);
  await page.goto(`/${shipId}/panel/tactical`);
  await expect(page.getByRole('heading', { name: 'Plasma Lance Alpha' })).toBeVisible();

  const scale = await page.locator('.panel-grid-scaler').evaluate((el) => el.getBoundingClientRect().width / (el as HTMLElement).offsetWidth);
  expect(scale).toBeCloseTo(1, 2);

  const sizes = await page.locator('.react-grid-item').evaluateAll((items) =>
    items
      .flatMap((item) => [...item.querySelectorAll('*')])
      .filter((el) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()))
      .map((el) => ({ text: el.textContent, size: parseFloat(getComputedStyle(el).fontSize) })),
  );
  expect(sizes.length).toBeGreaterThan(30);
  // The gauges' − and + are symbols, not reading text
  expect(sizes.filter(({ text, size }) => size < 12 && !/^[−+]$/.test(text ?? ''))).toEqual([]);

  const strip = (await page.locator('.top-strip').boundingBox())!;
  const title = (await page.locator('.react-grid-item').first().boundingBox())!;
  expect(title.y).toBeGreaterThanOrEqual(strip.y + strip.height);
});

test('a compact weapon arms and fires, and its details choose a target', async ({ page, request }) => {
  const { shipId, lance } = await setUp(page, request);
  const contact = await (
    await request.post('/api/sensor-contacts', { data: { ship_id: shipId, label: 'E2E Raider', visible: true, range_km: 12 } })
  ).json();
  await page.goto(`/${shipId}/panel/tactical`);
  const weapon = page.locator('.weapon-compact', { hasText: lance.name });

  await weapon.getByRole('button', { name: 'Expand Plasma Lance Alpha' }).click();
  const dialog = page.getByRole('dialog', { name: lance.name });
  await dialog.getByRole('button', { name: /E2E Raider/ }).click();
  await expect(dialog.getByRole('button', { name: /E2E Raider/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.top-strip')).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(weapon).toContainText('Aimed at E2E Raider');

  await expect(weapon.getByRole('button', { name: /^fire/i })).toBeDisabled();
  await weapon.getByRole('button', { name: 'Armed' }).click();
  await weapon.getByRole('button', { name: /^fire/i }).click();
  await expect(weapon).toContainText(/cooling/i);

  await request.patch(`/api/assets/${lance.id}`, { data: { is_armed: false, current_target: null } });
  await request.delete(`/api/sensor-contacts/${contact.id}`);
});

test('the short asset list shows every asset and expands to the full table', async ({ page, request }) => {
  const { shipId, assets } = await setUp(page, request);
  await page.goto(`/${shipId}/panel/tactical`);
  const rows = page.locator('.asset-list__row');
  await expect(rows).toHaveCount(assets.length);

  // Too narrow for two columns: the troubled asset must be among those still shown
  const probe = assets.find((a) => a.name === 'Starboard PDC Array')!;
  await request.patch(`/api/assets/${probe.id}`, { data: { status: 'critical' } });
  await page.setViewportSize({ width: 1000, height: 768 });
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText(probe.name);
  await expect(page.getByRole('button', { name: 'Expand assets' })).toContainText(`+${assets.length - 3} more`);

  await page.getByRole('button', { name: 'Expand assets' }).click();
  const dialog = page.getByRole('dialog', { name: 'Assets' });
  for (const asset of assets) await expect(dialog.getByRole('cell', { name: asset.name, exact: true })).toBeVisible();
  await request.patch(`/api/assets/${probe.id}`, { data: { status: 'operational' } });
});
