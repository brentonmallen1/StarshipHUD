import { test, expect, type APIRequestContext, type Page } from './console';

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

test('the panel editor previews the compact view, and its controls do nothing', async ({ page, request }) => {
  const { shipId, lance } = await setUp(page, request);
  await page.addInitScript(() => localStorage.setItem('starship-hud-role', 'gm'));
  await request.patch(`/api/assets/${lance.id}`, { data: { is_armed: false } });
  await page.goto(`/${shipId}/admin/panel/tactical`);
  const box = page.locator('.react-grid-item', { hasText: lance.name }).first();
  const compact = box.locator('.weapon-compact');
  await expect(compact).toBeVisible();
  await expect(box).toContainText('Asset Display · compact');

  // Real clicks at the control's position, as a GM arranging widgets would make
  const armed = (await compact.getByText('ARMED', { exact: true }).boundingBox())!;
  await page.mouse.click(armed.x + armed.width / 2, armed.y + armed.height / 2);
  await page.waitForTimeout(500);
  expect((await (await request.get(`/api/assets/${lance.id}`)).json()).is_armed).toBe(false);

  // A widget the GM has not linked yet must not pass for a working weapon
  const panels: { id: string; slug: string }[] = await (await request.get(`/api/panels?ship_id=${shipId}`)).json();
  const { id } = panels.find((p) => p.slug === 'tactical')!;
  const extra = await (
    await request.post(`/api/panels/${id}/widgets`, {
      data: { panel_id: id, widget_type: 'asset_display', x: 0, y: 21, width: 12, height: 6, config: {} },
    })
  ).json();
  await expect(page.getByText('not linked')).toBeVisible();
  await expect(page.locator('.weapon-compact')).toHaveCount(5);
  await request.delete(`/api/panels/widgets/${extra.id}`);

  // Growing the box past the compact height switches the preview before anything is saved
  await page.route('**/layout', (route) => route.abort());
  await box.hover();
  const handle = (await box.locator('.react-resizable-handle-s').boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 100, { steps: 5 });
  // The grid moves the edge itself, so easing would leave it behind the pointer
  await expect(box).toHaveClass(/resizing/);
  expect(await box.evaluate((el) => getComputedStyle(el).transitionProperty)).toBe('none');
  await page.mouse.up();
  await expect(compact).toHaveCount(0);
});
