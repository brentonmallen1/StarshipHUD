import { test, expect } from './console';

test('without login, a browser becomes the GM from the console menu and a player again', async ({ page, request }) => {
  // Given a new browser, which starts as a player
  const [ship] = await (await request.get('/api/ships')).json();
  await page.goto(`/${ship.id}/panels`);
  const menu = page.getByRole('navigation', { name: 'Station navigation' });
  const open = page.getByRole('button', { name: 'Open station navigator' });
  await open.click();
  await expect(menu.getByRole('button', { name: 'Admin Panel' })).toHaveCount(0);

  // When they become the GM, then the admin panel opens
  await menu.getByRole('button', { name: 'Become the GM' }).click();
  await menu.getByRole('button', { name: 'Admin Panel' }).click();
  await page.waitForURL(/\/admin$/);
  await expect(page.locator('.admin-layout')).toBeVisible();

  // When they become a player on another console, then the admin panel is gone, also after a reload
  await page.goto(`/${ship.id}/panels`);
  await open.click();
  await menu.getByRole('button', { name: 'Become a player' }).click();
  await page.reload();
  await open.click();
  await expect(menu.getByRole('button', { name: 'Become the GM' })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Admin Panel' })).toHaveCount(0);
});
