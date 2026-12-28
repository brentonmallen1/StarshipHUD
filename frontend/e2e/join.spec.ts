import { test, expect, type APIRequestContext, type Page } from './console';

async function demoShip(request: APIRequestContext): Promise<string> {
  return (await (await request.get('/api/ships')).json())[0].id;
}

/** A device of its own: its own storage, as a phone has */
async function openDevice(page: Page, role: 'gm' | 'player', size: { width: number; height: number }) {
  const context = await page.context().browser()!.newContext({ viewport: size, baseURL: test.info().project.use.baseURL });
  await context.addInitScript((value) => {
    if (!localStorage.getItem('starship-hud-role')) localStorage.setItem('starship-hud-role', value);
    sessionStorage.setItem('booted-ship', location.pathname.split('/')[1]);
  }, role);
  return context.newPage();
}

const PHONE = { width: 390, height: 844 };
const LAPTOP = { width: 1366, height: 768 };

test('a phone gives a name, picks a console, and the GM sees both', async ({ page, request }) => {
  const shipId = await demoShip(request);
  const gm = await openDevice(page, 'gm', LAPTOP);
  await gm.goto(`/${shipId}/admin/scenarios`);
  const join = gm.getByRole('button', { name: /^Join/ });
  await join.click();
  const dialog = gm.getByRole('dialog', { name: 'Join the ship' });

  const phone = await openDevice(page, 'player', PHONE);
  await phone.goto(`/${shipId}`);
  await phone.getByRole('textbox', { name: 'Your name' }).fill('Mara');
  // A tap on a station, without Enter first
  await phone.getByRole('button', { name: /Operations/ }).click();
  const row = dialog.getByRole('listitem').filter({ hasText: 'Mara' });
  await expect(row).toContainText('Choosing a console', { timeout: 10_000 });

  // A station with several consoles
  const item = phone.locator('.mobile-panel-item').first();
  const consoleName = (await item.textContent())!;
  await item.click();
  await expect(phone).toHaveURL(new RegExp(`/${shipId}/panel/`));
  await expect(phone.locator('.panel-view, .widget-grid, .react-grid-layout').first()).toBeVisible();
  await expect(row).toContainText(consoleName, { timeout: 10_000 });

  // Back at the stations, turned on its side
  await phone.goto(`/${shipId}/panels`);
  await phone.setViewportSize({ width: 1024, height: 768 });
  await expect(phone.getByRole('textbox', { name: 'Your name' })).toHaveValue('Mara');

  // A refresh stays the same screen, and the phone remembers the name
  const reported = phone.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/screens/'));
  await phone.reload();
  await reported;
  const screens: { name: string }[] = await (await request.get(`/api/live/${shipId}/screens`)).json();
  expect(screens.filter((screen) => screen.name === 'Mara')).toHaveLength(1);

  await gm.context().close();
  await phone.context().close();
});

test('a GM who looks at the player view is not at a console', async ({ page, request }) => {
  const shipId = await demoShip(request);
  const reports: string[] = [];
  const gm = await openDevice(page, 'gm', LAPTOP);
  gm.on('request', (r) => { if (r.method() === 'PUT') reports.push(r.url()); });
  await gm.goto(`/${shipId}/panels`);
  await expect(gm.locator('.station-node').first()).toBeVisible();
  await expect(gm.getByRole('textbox', { name: 'Your name' })).toHaveCount(0);
  await gm.waitForTimeout(500);
  expect(reports).toEqual([]);
  await gm.context().close();
});

test('the code holds the ship, at an address that phones can reach', async ({ page, request }) => {
  const shipId = await demoShip(request);
  await page.context().grantPermissions(['clipboard-read']);
  await page.addInitScript(() => localStorage.setItem('starship-hud-role', 'gm'));
  await page.goto(`/${shipId}/admin/systems`);
  await page.getByRole('button', { name: /^Join/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Join the ship' });

  // The tests run on 127.0.0.1, which on a phone is the phone
  await expect(dialog.getByText("Phones can't open 127.0.0.1")).toBeVisible();
  await expect(dialog.getByRole('img')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Copy' })).toBeDisabled();

  const field = dialog.getByLabel('Address of the HUD');
  await field.fill('192.168.1.20');
  const { port } = new URL(page.url());
  const link = `http://192.168.1.20:${port}/${shipId}`;
  await expect(dialog.getByRole('img', { name: `QR code for ${link}` })).toBeVisible();
  await expect(dialog.getByText("Phones can't open")).toHaveCount(0);

  // Closing with Escape, straight from the field, keeps the address
  await field.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: /^Join/ }).click();
  await expect(field).toHaveValue(`http://192.168.1.20:${port}`);

  await dialog.getByRole('button', { name: 'Copy' }).click();
  await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
});
