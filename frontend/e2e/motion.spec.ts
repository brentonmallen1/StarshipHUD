import { test, expect, type Page } from '@playwright/test';

const WIDGETS = ['pulse', 'radar_ping', 'waveform'];

/** How many different pictures each canvas shows over half a second. */
async function framesShown(page: Page): Promise<number[]> {
  const seen = WIDGETS.map(() => new Set<string>());
  for (let i = 0; i < 5; i++) {
    const shots = await page.locator('canvas').evaluateAll((all) => all.map((c) => (c as HTMLCanvasElement).toDataURL()));
    expect(shots).toHaveLength(WIDGETS.length);
    shots.forEach((shot, n) => seen[n].add(shot));
    await page.waitForTimeout(100);
  }
  return seen.map((s) => s.size);
}

test('canvas effects hold still for players who ask for reduced motion', async ({ page, request }) => {
  const ship = (await (await request.post('/api/ships', { data: { name: 'Motion Test', seed_type: 'blank' } })).json()).id;
  const panel = await (
    await request.post('/api/panels', { data: { ship_id: ship, name: 'Fx', slug: 'fx', station_group: 'command' } })
  ).json();
  // An unlinked waveform is a flat line, which would look still either way
  const system = `${ship}-core`;
  await request.post('/api/system-states', { data: { id: system, ship_id: ship, name: 'Core', value: 100, max_value: 100 } });
  for (const [i, widget_type] of WIDGETS.entries()) {
    await request.post(`/api/panels/${panel.id}/widgets`, {
      data: { panel_id: panel.id, widget_type, x: i * 8, y: 0, width: 8, height: 8, config: { effect: 'strobe' }, bindings: { system_state_id: system } },
    });
  }
  await page.addInitScript(() => localStorage.setItem('starship-hud-role', 'player'));

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/${ship}/panel/fx`);
  await expect(page.locator('canvas')).toHaveCount(WIDGETS.length);
  await page.waitForTimeout(500);
  expect(await framesShown(page)).toEqual([1, 1, 1]);

  // The setting can change while the console is open
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForTimeout(300);
  for (const count of await framesShown(page)) expect(count).toBeGreaterThan(1);
  await request.delete(`/api/ships/${ship}`);
});
