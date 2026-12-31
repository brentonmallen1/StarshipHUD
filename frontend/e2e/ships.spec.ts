import { test, expect, type APIRequestContext, type Page } from './console';

const asRole = (page: Page, role: 'player' | 'gm') =>
  page.addInitScript((value) => localStorage.setItem('starship-hud-role', value), role);

const createFreighter = async (request: APIRequestContext, name: string): Promise<string> =>
  (await (await request.post('/api/ships', { data: { name, starter: 'freighter' } })).json()).id;

test('an empty install offers the ships by itself, and its creator becomes the GM', async ({ page, request }) => {
  // Given an install without ships, opened by a browser that nobody has set up
  await page.route('**/api/auth/my-ships', (route) => route.fulfill({ json: [] }));
  await page.goto('/');
  const dialog = page.getByRole('dialog', { name: 'New ship' });
  const name = dialog.getByLabel('Ship name');
  const registry = dialog.getByLabel('Registry');
  await expect(name).toHaveValue('ISV Constellation');

  // When they type a name and then choose another ship
  await name.fill('Test Hauler');
  await dialog.getByText('Light freighter').click();

  // Then their name stays, and the fields they left alone follow the ship
  await expect(name).toHaveValue('Test Hauler');
  await expect(registry).toHaveValue('LF-2209');
  await dialog.getByRole('button', { name: 'Create ship' }).click();
  await page.waitForURL(/\/panels$/);
  const shipId = new URL(page.url()).pathname.split('/')[1];
  const ship = await (await request.get(`/api/ships/${shipId}`)).json();
  expect(ship).toMatchObject({ name: 'Test Hauler', ship_class: 'Light freighter', registry: 'LF-2209' });
  expect(await page.evaluate(() => localStorage.getItem('starship-hud-role'))).toBe('gm');
  await request.delete(`/api/ships/${shipId}`);
});

test('importing the first ship makes the GM too, and the result stays on screen', async ({ page, request }) => {
  // Given an install that has one ship from the moment the import is done
  const source = await createFreighter(request, 'Test Import');
  const file = await (await request.get(`/api/ships/${source}/export`)).body();
  await request.delete(`/api/ships/${source}`);
  let imported: { ship_id: string; ship_name: string }[] = [];
  await page.route('**/api/auth/my-ships', (route) => route.fulfill({ json: imported }));
  await page.route('**/api/ships/import*', async (route) => {
    const response = await route.fetch();
    const { ship } = await response.json();
    imported = [{ ship_id: ship.id, ship_name: ship.name }];
    await route.fulfill({ response });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Import a ship' }).click();
  const dialog = page.getByRole('dialog', { name: 'Import Ship' });
  await dialog.locator('input[type=file]').setInputFiles({ name: 'ship.zip', mimeType: 'application/zip', buffer: file });
  const listed = page.waitForResponse(async (r) => r.url().endsWith('/my-ships') && (await r.json()).length === 1);

  // When the import is done and the ship list has loaded again
  await dialog.getByRole('button', { name: 'Import Ship', exact: true }).click();
  await listed;

  // Then the browser is the GM's, and the dialog leaves only when they close it
  await expect(dialog.getByText('Ship Imported Successfully')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.berth-node .ship-name', { hasText: 'Test Import' })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/ships');
  expect(await page.evaluate(() => localStorage.getItem('starship-hud-role'))).toBe('gm');
  await request.delete(`/api/ships/${imported[0].ship_id}`);
});

test('a name in use is refused inside the dialog, and a blank ship clears the suggestions', async ({ page, request }) => {
  await asRole(page, 'gm');
  await page.goto('/ships');
  await page.locator('.berth-node.vacant').click();
  const dialog = page.getByRole('dialog', { name: 'New ship' });
  await dialog.getByRole('button', { name: 'Create ship' }).click();
  await expect(dialog.getByText('"ISV Constellation" already exists')).toBeVisible();
  await dialog.getByText('Blank ship').click();
  await expect(dialog.getByLabel('Ship name')).toHaveValue('');
  await expect(dialog.getByRole('button', { name: 'Create ship' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Import a ship' }).click();
  await expect(page.getByRole('dialog', { name: 'Import Ship' })).toBeVisible();
  expect((await (await request.get('/api/ships')).json()).length).toBeGreaterThan(0);
});

/** Where a marker's centre sits on the deck's picture, from 0 to 1 */
async function spotOnPicture(page: Page, marker: string): Promise<{ x: number; y: number }> {
  const picture = page.locator('.deck-plan__picture');
  await expect(picture).toBeVisible();
  const icon = (await page.locator(marker).first().boundingBox())!;
  const deck = (await picture.boundingBox())!;
  return {
    x: (icon.x + icon.width / 2 - deck.x) / deck.width,
    y: (icon.y + icon.height / 2 - deck.y) / deck.height,
  };
}

test('a marker sits on the same spot of the picture in the editor and on the console', async ({ page, request }) => {
  // Given a tall deck plan, shown in two boxes of different shapes
  const shipId = await createFreighter(request, 'Test Marker');
  const layers = await (await request.get(`/api/holomap/layers?ship_id=${shipId}`)).json();
  const upper = await (await request.get(`/api/holomap/layers/${layers[0].id}`)).json();
  const leak = upper.markers.find((marker: { type: string }) => marker.type === 'hazard');
  await asRole(page, 'gm');
  for (const [path, marker] of [
    [`/${shipId}/panel/cargo-hold`, '.radar-marker.type-hazard'],
    [`/${shipId}/admin/holomap`, '.editor-marker.type-hazard'],
  ]) {
    await page.goto(path);
    const spot = await spotOnPicture(page, marker);
    expect(spot.x, path).toBeCloseTo(leak.x, 2);
    expect(spot.y, path).toBeCloseTo(leak.y, 2);
  }

  // When the GM places a marker with a click on the picture
  await page.getByRole('button', { name: '+ Place Marker' }).click();
  const deck = (await page.locator('.deck-plan__picture').boundingBox())!;
  await page.mouse.click(deck.x + deck.width * 0.4, deck.y + deck.height * 0.1);

  // Then it is stored as a place on the picture
  await expect
    .poll(async () => {
      const { markers } = await (await request.get(`/api/holomap/layers/${upper.id}`)).json();
      return markers
        .filter((marker: { x: number; y: number }) => Math.abs(marker.x - 0.4) < 0.01 && Math.abs(marker.y - 0.1) < 0.01)
        .length;
    })
    .toBe(1);
  await request.delete(`/api/ships/${shipId}`);
});
