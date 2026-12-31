import { test, expect } from './console';

test('a GM adds a system over plain http', async ({ page, request }) => {
  const [ship] = await (await request.get('/api/ships')).json();
  await page.addInitScript(() => {
    localStorage.setItem('starship-hud-role', 'gm');
    // Browsers leave it out on http, but localhost, where the tests run, counts as secure
    delete (Crypto.prototype as Partial<Crypto>).randomUUID;
  });
  await page.goto(`/${ship.id}/admin/systems`);
  await page.getByRole('button', { name: '+ Add System' }).click();
  await page.getByPlaceholder('e.g., Hull Integrity').fill('Airlock');
  const created = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/system-states'), { timeout: 5000 });
  await page.getByRole('button', { name: 'Add System', exact: true }).click();
  const response = await created;
  expect(response.ok()).toBe(true);
  await request.delete(`/api/system-states/${(await response.json()).id}`);
});
