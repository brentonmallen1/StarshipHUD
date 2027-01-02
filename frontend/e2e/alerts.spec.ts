import { test, expect, type APIRequestContext, type Page } from './console';

async function blankShip(request: APIRequestContext): Promise<string> {
  const res = await request.post('/api/ships', { data: { name: 'Alert Test' } });
  return (await res.json()).id;
}

const asPlayer = (page: Page) => page.addInitScript(() => localStorage.setItem('starship-hud-role', 'player'));

test('an open alert stays in the strip however many events follow it', async ({ page, request }) => {
  const ship = await blankShip(request);
  const event = (type: string, message: string, data = {}) =>
    request.post('/api/events', { data: { ship_id: ship, type, severity: 'critical', message, data } });
  await event('alert', 'Reactor breach', { ship_wide: true, acknowledged: false });
  for (let i = 0; i < 25; i++) await event('log_entry', `Routine entry ${i}`);

  await asPlayer(page);
  await page.goto(`/${ship}/panels`);
  await expect(page.locator('.alert-ticker-headline')).toHaveText('Reactor breach');
  await request.delete(`/api/ships/${ship}`);
});

test('the strip lists systems dragged down by a parent, and leads with the cause', async ({ page, request }) => {
  const ship = await blankShip(request);
  const system = (id: string, name: string, value: number, depends_on: string[] = []) =>
    request.post('/api/system-states', { data: { id: `${ship}-${id}`, ship_id: ship, name, value, max_value: 100, depends_on } });
  await system('core', 'Core', 100);
  await system('arrays', 'Arrays', 100, [`${ship}-core`]);
  await request.patch(`/api/system-states/${ship}-core`, { data: { status: 'critical' } });

  await asPlayer(page);
  await page.goto(`/${ship}/panels`);
  await expect(page.locator('.alert-ticker-headline')).toContainText('Core: CRITICAL');
  await page.locator('.alert-ticker-header').click();
  await expect(page.locator('.alert-ticker-item')).toHaveCount(2);
  await expect(page.locator('.alert-ticker-item').last()).toContainText('Arrays: CRITICAL (due to Core)');
  await request.delete(`/api/ships/${ship}`);
});

test('the status overview counts a system by the status its parent holds it to', async ({ page, request }) => {
  const ship = await blankShip(request);
  const system = (id: string, name: string, depends_on: string[] = []) =>
    request.post('/api/system-states', { data: { id: `${ship}-${id}`, ship_id: ship, name, value: 100, max_value: 100, depends_on } });
  await system('core', 'Core');
  await system('arrays', 'Arrays', [`${ship}-core`]);
  await request.patch(`/api/system-states/${ship}-core`, { data: { status: 'critical' } });
  const panel = await (
    await request.post('/api/panels', { data: { ship_id: ship, name: 'Ops', slug: 'ops', station_group: 'operations' } })
  ).json();
  await request.post(`/api/panels/${panel.id}/widgets`, {
    data: { panel_id: panel.id, widget_type: 'system_status_overview', x: 0, y: 0, width: 12, height: 12, config: {} },
  });

  await asPlayer(page);
  await page.goto(`/${ship}/panel/ops`);
  await expect(page.locator('.status-tile.status-critical .status-count')).toHaveText('2');
  await page.locator('.status-tile.status-critical').click();
  const list = page.getByRole('dialog', { name: 'Critical Systems' });
  await expect(list.locator('.system-list-item')).toHaveCount(2);
  await expect(list.locator('.system-list-item', { hasText: 'Arrays' })).toContainText('due to Core');
  await request.delete(`/api/ships/${ship}`);
});

test('clearing an alert empties the feed, but the session still logs it', async ({ page, request }) => {
  const ship = await blankShip(request);
  const session = await (await request.post('/api/game-sessions', { data: { ship_id: ship } })).json();
  await request.post('/api/events', {
    data: { ship_id: ship, type: 'alert', severity: 'critical', message: 'Reactor breach', data: { acknowledged: true } },
  });
  const panel = await (
    await request.post('/api/panels', { data: { ship_id: ship, name: 'Ops', slug: 'ops', station_group: 'operations' } })
  ).json();
  await request.post(`/api/panels/${panel.id}/widgets`, {
    data: { panel_id: panel.id, widget_type: 'alert_feed', x: 0, y: 0, width: 24, height: 12, config: {} },
  });

  await asPlayer(page);
  await page.goto(`/${ship}/panel/ops`);
  await page.getByRole('button', { name: /^Show all alerts/ }).click();
  await page.getByRole('button', { name: 'Clear acknowledged alert: Reactor breach' }).click();
  await expect(page.locator('.alert-item')).toHaveCount(0);
  const log = await (await request.get(`/api/game-sessions/${session.id}/events`)).json();
  expect(log.map((e: { message: string }) => e.message)).toContain('Reactor breach');
  await request.delete(`/api/ships/${ship}`);
});

test('a solved minigame shows the message', async ({ page, request }) => {
  const ship = await blankShip(request);
  const words = 'alpha bravo charlie delta echo'.split(' ');
  const tx = await (
    await request.post('/api/events', {
      data: {
        ship_id: ship, type: 'transmission_received', message: 'Incoming',
        data: { sender_name: 'Ghost', channel: 'encrypted', encrypted: true, signal_strength: 80, text: words.join(' '), difficulty: 'easy', minigame_seed: 7 },
      },
    })
  ).json();
  const panel = await (
    await request.post('/api/panels', { data: { ship_id: ship, name: 'Comms', slug: 'comms', station_group: 'communications' } })
  ).json();
  await request.post(`/api/panels/${panel.id}/widgets`, {
    data: { panel_id: panel.id, widget_type: 'transmission_console', x: 0, y: 0, width: 24, height: 12, config: {} },
  });

  await asPlayer(page);
  await page.goto(`/${ship}/panel/comms`);
  await page.locator('.decrypt-btn').click();
  await page.getByRole('button', { name: 'BEGIN DECRYPTION' }).click();
  // From the last slot, so that text shown in order of arrival or from the start is wrong
  for (const i of [4, 3, 2, 1, 0]) {
    await page.locator('.packet-card.available', { hasText: words[i] }).dragTo(page.locator('.sequence-slot').nth(i));
    if (i > 0) await expect(page.locator('.revealed-text')).toHaveText(`${words.slice(i).join(' ')}_`);
  }
  await expect(page.locator('.message-text')).toHaveText(words.join(' '));
  const after = await (await request.get(`/api/events/${tx.id}`)).json();
  expect(after.data.decrypted).toBe(true);
  await request.delete(`/api/ships/${ship}`);
});

test('moving a slider in the hard minigame does not restart the clock', async ({ page, request }) => {
  const ship = await blankShip(request);
  await request.post('/api/events', {
    data: {
      ship_id: ship, type: 'transmission_received', message: 'Incoming',
      data: { sender_name: 'Ghost', channel: 'encrypted', encrypted: true, signal_strength: 80, text: 'alpha bravo', difficulty: 'hard', minigame_seed: 7 },
    },
  });
  const panel = await (
    await request.post('/api/panels', { data: { ship_id: ship, name: 'Comms', slug: 'comms', station_group: 'communications' } })
  ).json();
  await request.post(`/api/panels/${panel.id}/widgets`, {
    data: { panel_id: panel.id, widget_type: 'transmission_console', x: 0, y: 0, width: 24, height: 12, config: {} },
  });

  await asPlayer(page);
  await page.goto(`/${ship}/panel/comms`);
  await page.locator('.decrypt-btn').click();
  await page.getByRole('button', { name: 'BEGIN DECRYPTION' }).click();
  const seconds = async () => {
    const [min, sec] = (await page.locator('.timer .info-value').textContent())!.split(':').map(Number);
    return min * 60 + sec;
  };
  const start = await seconds();
  await expect.poll(seconds).toBeLessThanOrEqual(start - 3);
  await page.locator('.control-slider').first().press('ArrowRight');
  await page.waitForTimeout(500);
  expect(await seconds()).toBeLessThanOrEqual(start - 3);
  await request.delete(`/api/ships/${ship}`);
});

test('the transmission console opens on the message sent last, and shows a new one at once', async ({ page, request }) => {
  const ship = await blankShip(request);
  const message = async (text: string, transmitted = true) =>
    (await request.post('/api/events', {
      data: {
        ship_id: ship, type: 'transmission_received', message: text, transmitted,
        data: { sender_name: 'Port Control', channel: 'hail', signal_strength: 90, text },
      },
    })).json();
  const prepared = await message('Prepared before play', false);
  let last = prepared;
  for (let i = 1; i <= 8; i++) last = await message(`Message ${i}`);
  const panel = await (
    await request.post('/api/panels', { data: { ship_id: ship, name: 'Comms', slug: 'comms', station_group: 'communications' } })
  ).json();
  await request.post(`/api/panels/${panel.id}/widgets`, {
    data: { panel_id: panel.id, widget_type: 'transmission_console', x: 0, y: 0, width: 24, height: 12, config: {} },
  });

  await asPlayer(page);
  await page.goto(`/${ship}/panel/comms`);
  const text = page.locator('.message-content');
  await expect(page.locator('.paged-list__position')).toHaveText('1 / 3');
  await expect(text.first()).toHaveText('Message 8');
  await expect(text.first()).toBeVisible();

  // Taking one away leaves a player on the older message they are reading
  await page.getByRole('button', { name: 'Previous page' }).click();
  await expect(page.getByText('Message 2')).toBeVisible();
  await request.post(`/api/events/${last.id}/clear`);
  await expect(text).toHaveCount(7);
  await expect(page.getByText('Message 2')).toBeVisible();

  await request.patch(`/api/events/${prepared.id}`, { data: { transmitted: true } });
  await expect(text.first()).toHaveText('Prepared before play');
  await expect(text.first()).toBeVisible();

  // A new one does not take the keyboard focus from a message that stays in view
  const clear = page.locator('.transmission-item', { hasText: 'Prepared before play' }).locator('.clear-btn');
  await clear.focus();
  await message('Message 9');
  await expect(text.first()).toHaveText('Message 9');
  await expect(clear).toBeFocused();
  await request.delete(`/api/ships/${ship}`);
});

test('an alert and a log entry prepared earlier come first when the GM shows them', async ({ page, request }) => {
  const ship = await blankShip(request);
  const event = async (type: string, message: string, transmitted = true) =>
    (await request.post('/api/events', { data: { ship_id: ship, type, severity: 'warning', message, transmitted } })).json();
  const prepared = [await event('alert', 'Prepared alert', false), await event('log_entry', 'Prepared entry', false)];
  await event('alert', 'Routine alert');
  // More than the feed used to read, so they pushed older alerts out of it
  await Promise.all(Array.from({ length: 60 }, (_, i) => event('log_entry', `Routine entry ${i}`)));
  const panel = await (
    await request.post('/api/panels', { data: { ship_id: ship, name: 'Ops', slug: 'ops', station_group: 'operations' } })
  ).json();
  for (const [i, widget_type] of ['alert_feed', 'ship_log'].entries()) {
    await request.post(`/api/panels/${panel.id}/widgets`, {
      data: { panel_id: panel.id, widget_type, x: i * 12, y: 0, width: 12, height: 18, config: {} },
    });
  }

  await asPlayer(page);
  await page.goto(`/${ship}/panel/ops`);
  await expect(page.locator('.alert-message')).toHaveText(['Routine alert']);
  await expect(page.locator('.log-entry__message').first()).toContainText('Routine entry');
  for (const { id } of prepared) await request.patch(`/api/events/${id}`, { data: { transmitted: true } });
  await expect(page.locator('.alert-message')).toHaveText(['Prepared alert', 'Routine alert']);
  await expect(page.locator('.log-entry__message').first()).toHaveText('Prepared entry');
  await expect(page.locator('.log-entry__message').first()).toBeVisible();
  await request.delete(`/api/ships/${ship}`);
});

test('the GM still finds what they prepared long ago', async ({ page, request }) => {
  const ship = await blankShip(request);
  const event = (type: string, message: string, more = {}) =>
    request.post('/api/events', { data: { ship_id: ship, type, severity: 'info', message, ...more } });
  await event('alert', 'Prepared alert', { transmitted: false });
  await event('log_entry', 'Prepared entry', { transmitted: false, source: 'gm' });
  await event('transmission_received', 'Prepared message', { transmitted: false, data: { sender_name: 'Old friend' } });
  // More of each than the pages used to read
  for (let batch = 0; batch < 4; batch++) {
    await Promise.all(Array.from({ length: 52 }, (_, i) => event('status_change', `Routine ${batch}-${i}`)));
  }
  await Promise.all(Array.from({ length: 52 }, (_, i) => event('transmission_received', `Routine message ${i}`)));

  await page.addInitScript(() => localStorage.setItem('starship-hud-role', 'gm'));
  await page.goto(`/${ship}/admin/alerts`);
  for (const [section, message] of [['Alerts', 'Prepared alert'], ['Log', 'Prepared entry']]) {
    await page.locator('.section-collapse-toggle', { hasText: section }).click();
    await expect(page.getByRole('cell', { name: message, exact: true })).toBeVisible();
  }
  await page.goto(`/${ship}/admin/transmissions`);
  await expect(page.getByText('Old friend')).toBeVisible();
  await request.delete(`/api/ships/${ship}`);
});
