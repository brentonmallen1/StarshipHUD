import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, expect, type APIRequestContext, type Page } from './console';

const RECAP = 'The crew found the freighter dead in space.\n\nSomeone had been there first.';

async function blankShip(request: APIRequestContext): Promise<string> {
  const res = await request.post('/api/ships', { data: { name: 'Session Test', seed_type: 'blank' } });
  return (await res.json()).id;
}

async function endedSession(request: APIRequestContext, ship: string, title: string): Promise<string> {
  const session = await (await request.post('/api/game-sessions', { data: { ship_id: ship, title } })).json();
  await request.post(`/api/game-sessions/${session.id}/end`);
  return session.id;
}

const asGM = (page: Page) => page.addInitScript(() => localStorage.setItem('starship-hud-role', 'gm'));

/** Stands in for Ollama and the like */
async function aiServer(answered = Promise.resolve()): Promise<{ server: Server; address: string }> {
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    req.resume().on('end', async () => {
      if (req.url !== '/v1/models') await answered;
      if (req.url === '/v1/models') res.end(JSON.stringify({ data: [{ id: 'story-large' }, { id: 'story-small' }] }));
      else res.end(JSON.stringify({ choices: [{ message: { content: RECAP } }] }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, address: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` };
}

test('a GM runs a session, writes its recap, and players read it', async ({ page, request }) => {
  await asGM(page);
  const ship = await blankShip(request);

  // Given a session that was started and ended on the page
  await page.goto(`/${ship}/admin/sessions`);
  await page.getByLabel('New session, title (optional)').fill('Salvage Rights');
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByText('Session 1, running')).toBeVisible();
  await page.getByRole('button', { name: 'End session' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'End session' }).click();

  // When the GM writes the recap, then unsaved text survives a reload
  const recap = page.getByRole('textbox', { name: 'Recap' });
  await recap.fill(RECAP);
  await page.reload();
  await expect(recap).toHaveValue(RECAP);

  // And a console offers no campaign log before the recap is shared
  await page.goto(`/${ship}/campaign-log`);
  await expect(page.getByText('No recaps yet')).toBeVisible();
  await page.goBack();
  await page.getByRole('button', { name: 'Share with players' }).click();
  await expect(page.getByText('Shared with players')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();

  await page.goto(`/${ship}`);
  await page.getByRole('button', { name: /navigator|station/i }).first().click();
  await page.getByRole('button', { name: 'Campaign log' }).click();
  await expect(page.getByRole('heading', { name: 'Salvage Rights' })).toBeVisible();
  await expect(page.getByText('Someone had been there first.')).toBeVisible();
  await expect(page.getByText('Shots fired')).toBeVisible();
  await request.delete(`/api/ships/${ship}`);
});

test('a long campaign log is paged and never scrolls', async ({ page, request }) => {
  const ship = await blankShip(request);
  const system = await (
    await request.post('/api/system-states', { data: { id: `${ship}_reactor`, ship_id: ship, name: 'Main Reactor', status: 'operational', value: 90 } })
  ).json();
  const title = 'Chapter 12'.padEnd(80, ' of the long way home');
  for (let i = 1; i <= 12; i++) {
    const session = await (
      await request.post('/api/game-sessions', { data: { ship_id: ship, title: i === 12 ? title : `Chapter ${i}` } })
    ).json();
    const id = session.id;
    if (i === 12) await request.patch(`/api/system-states/${system.id}`, { data: { status: 'critical' } });
    await request.post(`/api/game-sessions/${id}/end`);
    const long = 'the raiders came back around the moon and '.repeat(60);
    const text = Array.from({ length: 14 }, (_, n) => `Part ${n + 1} of chapter ${i}. ${'The ship drifted on. '.repeat(12)}`);
    await request.patch(`/api/game-sessions/${id}`, { data: { recap: [...text, long].join('\n\n') } });
    await request.post(`/api/game-sessions/${id}/share`);
  }
  // The least room there is: the longest title, a closest call, and a theme with a wide typeface too
  const sizes = [[1366, 768], [1024, 600], [390, 844], [667, 375]];
  for (const [theme, width, height] of ['baseline', 'tactical'].flatMap((t) => sizes.map(([w, h]) => [t, w, h] as const))) {
    await request.patch(`/api/ships/${ship}`, { data: { theme_preset: theme } });
    await page.setViewportSize({ width, height });
    await page.goto(`/${ship}/campaign-log`);
    await expect(page.getByRole('heading', { name: 'Chapter 12' })).toBeVisible();
    await expect(page.getByText('Main Reactor, Critical')).toBeVisible();
    if (theme === 'tactical') await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByText('Part 1 of chapter 12.')).toBeVisible();
    const overflow = await page.evaluate(() => {
      const root = document.scrollingElement!;
      return [root.scrollHeight - root.clientHeight, root.scrollWidth - root.clientWidth];
    });
    expect(overflow, `${theme} ${width}x${height}`).toEqual([0, 0]);
    await expect(page.getByText('Shots fired')).toBeInViewport({ ratio: 1 });
    // Page by page to the end, where one paragraph is longer than any page
    const recap = page.getByRole('article');
    const pages = Number((await recap.locator('.paged-list__position').innerText()).split('/')[1]);
    expect(pages).toBeGreaterThan(1);
    for (let n = 1; n <= pages; n++) {
      await expect(recap.getByText(`${n} / ${pages}`)).toBeVisible();
      const hidden = await recap.locator('.paged-list__rows').evaluate((el) => el.scrollHeight - el.clientHeight);
      expect(hidden, `${theme} ${width}x${height}, page ${n}`).toBeLessThanOrEqual(1);
      if (n < pages) await recap.getByRole('button', { name: 'Next page' }).click();
    }
    await expect(recap.getByText('raiders came back').last()).toBeVisible();
  }
  await request.delete(`/api/ships/${ship}`);
});

test('an admin connects an AI model, and the GM gets a draft from it', async ({ page, request }) => {
  await asGM(page);
  const { server, address } = await aiServer();
  const ship = await blankShip(request);
  const session = await endedSession(request, ship, 'Salvage Rights');
  try {
    // Given no connection, the editor offers none of it but the way to the settings
    await page.goto(`/${ship}/admin/sessions/${session}`);
    await expect(page.getByRole('button', { name: 'Draft it for me' })).toBeHidden();
    await page.getByRole('link', { name: 'Set up AI drafts' }).click();

    // When an admin gives an address, the models of that server can be picked
    await page.getByLabel('Server address (OpenAI-compatible API)').fill(address);
    await page.getByRole('button', { name: 'Refresh list' }).click();
    await expect(page.getByText('2 models found')).toBeVisible();
    await page.getByLabel('Model', { exact: true }).selectOption('story-large');
    await page.getByRole('button', { name: 'Test', exact: true }).click();
    await expect(page.getByText('story-large answered')).toBeVisible();

    // And a changed prompt can be put back
    const rules = page.getByLabel('Style and rules');
    const original = await rules.inputValue();
    await rules.fill('Write like a pirate.');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await page.getByRole('button', { name: 'Restore default' }).click();
    await expect(rules).toHaveValue(original);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();

    // Then a draft fills the editor, unsaved, and what was sent can be read
    await page.goto(`/${ship}/admin/sessions/${session}`);
    await page.getByRole('button', { name: 'Draft it for me' }).click();
    await expect(page.getByRole('textbox', { name: 'Recap' })).toHaveValue(RECAP);
    await expect(page.getByRole('button', { name: 'Save' })).toBeEnabled();
    await page.getByRole('button', { name: 'See what was sent' }).click();
    await expect(page.getByRole('dialog')).toContainText(original.slice(0, 40));
    await expect(page.getByRole('dialog')).toContainText('Someone had been there first.');
  } finally {
    await request.patch('/api/recap-settings', { data: { base_url: null, model: null } });
    await request.delete(`/api/ships/${ship}`);
    server.close();
  }
});

test('a server that does not answer is reported beside the buttons', async ({ page, request }) => {
  await asGM(page);
  const ship = await blankShip(request);
  await page.goto(`/${ship}/admin/recap-settings`);
  await page.getByLabel('Server address (OpenAI-compatible API)').fill('http://127.0.0.1:9/v1');
  await page.getByRole('button', { name: 'Refresh list' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'No list of models' })).toBeVisible();
  await request.patch('/api/recap-settings', { data: { base_url: null } });
  await request.delete(`/api/ships/${ship}`);
});

test('a saved key stays when the key field is emptied, and goes only on request', async ({ page, request }) => {
  await asGM(page);
  const ship = await blankShip(request);
  const hasKey = async () => (await (await request.get('/api/recap-settings')).json()).has_key;
  await request.patch('/api/recap-settings', { data: { base_url: 'http://127.0.0.1:9/v1', api_key: 'secret' } });
  await page.goto(`/${ship}/admin/recap-settings`);
  const key = page.getByLabel('API key (Ollama needs none)');
  const save = page.getByRole('button', { name: 'Save changes' });

  await key.fill('x');
  await key.fill('');
  await expect(save).toBeDisabled();
  await page.getByLabel('Request', { exact: true }).fill('Be brief.');
  await save.click();
  await expect(save).toBeDisabled();
  expect(await hasKey()).toBe(true);

  await page.getByRole('button', { name: 'Remove key' }).click();
  await save.click();
  await expect(save).toBeDisabled();
  expect(await hasKey()).toBe(false);
  await request.patch('/api/recap-settings', { data: { base_url: null, recap_prompt: null } });
  await request.delete(`/api/ships/${ship}`);
});

test('leaving the editor loses neither a draft nor a save on its way', async ({ page, request }) => {
  await asGM(page);
  let answer = () => {};
  const { server, address } = await aiServer(new Promise<void>((resolve) => (answer = resolve)));
  const ship = await blankShip(request);
  const session = await endedSession(request, ship, 'Salvage Rights');
  await request.patch('/api/recap-settings', { data: { base_url: address, model: 'story-large' } });
  const recap = page.getByRole('textbox', { name: 'Recap' });
  const leave = async () => {
    await page.locator('.admin-nav-group-trigger', { hasText: 'Comms' }).hover();
    await page.getByRole('link', { name: 'Sessions' }).click();
    await expect(page.getByRole('heading', { name: 'Sessions', exact: true })).toBeVisible();
  };
  try {
    // Given a GM who leaves while the model writes, then the draft is still awaited on return
    await page.goto(`/${ship}/admin/sessions/${session}`);
    await page.getByRole('button', { name: 'Draft it for me' }).click();
    await leave();
    await page.getByRole('button', { name: 'Write recap' }).click();
    await expect(page.getByRole('button', { name: 'Drafting...' })).toBeDisabled();
    // The GM can write meanwhile, and that text gives way to the draft only when they say so
    await recap.fill('My own words.');
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
    answer();
    await expect(page.getByRole('button', { name: 'Draft it for me' })).toBeEnabled();
    await expect(recap).toHaveValue('My own words.');
    await page.getByRole('button', { name: /more|actions/i }).click();
    await page.getByRole('menuitem', { name: 'Use last draft' }).click();
    await page.getByRole('button', { name: 'Replace' }).click();
    await expect(recap).toHaveValue(RECAP);
    await recap.fill('');
    await page.getByRole('button', { name: 'Use this draft' }).click();
    await expect(recap).toHaveValue(RECAP);

    // And given one who leaves while a save is on its way, then the saved text isn't kept as unsaved
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(`**/api/game-sessions/${session}`, async (route) => {
      await held;
      await route.continue();
    });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await leave();
    release();
    await expect(page.getByRole('button', { name: 'Edit recap' })).toBeVisible();
    await expect.poll(() => page.evaluate((id) => sessionStorage.getItem(`recap-text:${id}`), session)).toBeNull();
  } finally {
    answer();
    await request.patch('/api/recap-settings', { data: { base_url: null, model: null } });
    await request.delete(`/api/ships/${ship}`);
    server.close();
  }
});
