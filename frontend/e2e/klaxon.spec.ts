import { test, expect, type APIRequestContext, type Page } from './console';

type Win = Window & { soundLog: string[]; blockSound?: boolean };

const setCondition = (request: APIRequestContext, shipId: string, posture: string) =>
  request.patch(`/api/ships/${shipId}/posture?posture=${posture}`);

/** Open a page as `role` with every sound recorded instead of played */
async function open(page: Page, request: APIRequestContext, role: 'player' | 'gm', path = '/panel/command') {
  const shipId: string = (await (await request.get('/api/ships')).json())[0].id;
  await page.addInitScript((value) => {
    localStorage.setItem('starship-hud-role', value);
    const win = window as unknown as Win;
    win.soundLog = [];
    HTMLMediaElement.prototype.play = function () {
      if (win.blockSound) return Promise.reject(new DOMException('blocked', 'NotAllowedError'));
      win.soundLog.push(new URL(this.src).pathname.split('/').pop()!);
      return Promise.resolve();
    };
  }, role);
  await page.goto(`/${shipId}${path}`);
  return shipId;
}

const sounds = (page: Page) => page.evaluate(() => (window as unknown as Win).soundLog);
const band = (page: Page, label: string) =>
  expect(page.locator('.condition-band')).toContainText(label, { timeout: 8000 });

test.afterEach(async ({ request }) => {
  await setCondition(request, (await (await request.get('/api/ships')).json())[0].id, 'green');
});

test('the klaxon sounds once per alarm on a GM screen, and not for the condition it opened on', async ({ page, request }) => {
  const shipId = (await (await request.get('/api/ships')).json())[0].id;
  await setCondition(request, shipId, 'red');
  await open(page, request, 'gm');
  await band(page, 'Condition Red');
  expect(await sounds(page)).toEqual([]);

  await setCondition(request, shipId, 'yellow');
  await band(page, 'Condition Yellow');
  expect(await sounds(page)).toEqual([]);

  await setCondition(request, shipId, 'general_quarters');
  await band(page, 'General Quarters');
  await expect.poll(() => sounds(page)).toEqual(['klaxon.mp3']);
});

test('a player console stays silent at red alert', async ({ page, request }) => {
  const shipId = await open(page, request, 'player');
  await expect(page.locator('.react-grid-item').first()).toBeVisible();
  await setCondition(request, shipId, 'red');
  await band(page, 'Condition Red');
  expect(await sounds(page)).toEqual([]);
});

test('the klaxon can be tested and switched off in settings', async ({ page, request }) => {
  const shipId = await open(page, request, 'gm', '/admin/settings');
  await page.getByRole('button', { name: 'Test sound' }).click();
  expect(await sounds(page)).toEqual(['klaxon.mp3']);

  await page.getByRole('checkbox', { name: 'Sound the klaxon' }).uncheck();
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Sound the klaxon' })).not.toBeChecked();

  await page.goto(`/${shipId}/panel/command`);
  await expect(page.locator('.react-grid-item').first()).toBeVisible();
  await setCondition(request, shipId, 'red');
  await band(page, 'Condition Red');
  expect(await sounds(page)).toEqual([]);
});

test('a klaxon the browser blocks says so', async ({ page, request }) => {
  const shipId = await open(page, request, 'gm');
  await expect(page.locator('.react-grid-item').first()).toBeVisible();
  await page.evaluate(() => { (window as unknown as Win).blockSound = true; });
  await setCondition(request, shipId, 'red');
  await expect(page.locator('.toast-error')).toContainText('click anywhere on this page', { timeout: 8000 });
});

test('coming back to a ship stays silent about an alarm raised while away', async ({ page, request }) => {
  const shipId = await open(page, request, 'gm');
  await expect(page.locator('.react-grid-item').first()).toBeVisible();
  const go = (path: string) =>
    page.evaluate((to) => {
      history.pushState({}, '', to);
      dispatchEvent(new PopStateEvent('popstate'));
    }, path);
  await go('/users');
  await expect(page.locator('.react-grid-item')).toHaveCount(0);
  await setCondition(request, shipId, 'red');
  await go(`/${shipId}/panel/command`);
  await band(page, 'Condition Red');
  await page.waitForTimeout(300); // the sound would start just after the band
  expect(await sounds(page)).toEqual([]);

  await setCondition(request, shipId, 'green');
  await expect(page.locator('.condition-band')).toHaveCount(0);
  await setCondition(request, shipId, 'red');
  await expect.poll(() => sounds(page)).toEqual(['klaxon.mp3']);
});
