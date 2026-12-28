import { describe, expect, it } from 'vitest';
import type { SystemState, SystemStatus } from '../types';
import { BOOT_SECONDS, bootFacts, bootLayout, bootLog, bootRows, rowPitch, tubeCurve } from './bootSequence';

const system = (id: string, depends_on: string[] = [], status: SystemStatus = 'operational'): SystemState => ({
  id, name: id, status, depends_on, ship_id: 's', value: 1, max_value: 1, unit: '%', created_at: '', updated_at: '',
});
const names = (systems: SystemState[], max = 99) => bootRows(systems, max).map((r) => r.name);

describe('bootRows', () => {
  it('lists each system after what feeds it, and unconnected ones last', () => {
    const systems = [system('fuel'), system('laser', ['grid']), system('grid', ['core']), system('core'), system('comms', ['grid'])];
    const rows = bootRows(systems, 99);
    expect(rows.map((r) => [r.name, r.depth, r.parent])).toEqual([
      ['core', 0, null], ['grid', 1, 0], ['laser', 2, 1], ['comms', 2, 1], ['fuel', null, null],
    ]);
    expect(rows.every((r, i) => i === 0 || r.at > rows[i - 1].at)).toBe(true);
  });

  it('shows systems that feed each other in a loop, and ignores feeds that are gone', () => {
    expect(names([system('a', ['b']), system('b', ['a']), system('c', ['deleted'])]).sort()).toEqual(['a', 'b', 'c']);
  });

  it('cuts power below a system that is offline or destroyed', () => {
    const rows = bootRows([system('core'), system('grid', ['core'], 'offline'), system('laser', ['grid']), system('scope', ['laser'])], 99);
    expect(rows.map((r) => [r.live, r.fed])).toEqual([[true, true], [false, true], [true, false], [true, false]]);
  });

  it('uses the status that the power tree allows, not the system\'s own', () => {
    expect(bootRows([{ ...system('laser'), effective_status: 'critical' }], 9)[0].status).toBe('critical');
  });

  it('sums up what does not fit, with the worst status among it', () => {
    const rows = bootRows([system('a'), system('b'), system('c', [], 'degraded'), system('d', [], 'critical'), system('e')], 3);
    expect(rows.map((r) => [r.name, r.status])).toEqual([['a', 'operational'], ['b', 'operational'], ['3 more systems', 'critical']]);
  });
});

describe('bootLog', () => {
  it('says what feeds each system, and names damage', () => {
    const rows = bootRows([system('core'), system('grid', ['core']), system('laser', ['grid', 'core'], 'critical'), system('radar', ['grid', 'core']), system('comms', ['grid'], 'offline'), system('fuel')], 99);
    expect(bootLog(rows, 99).map((l) => `${l.name} ${l.text}`).sort()).toEqual([
      'comms no answer', 'core started', 'fuel reporting', 'grid fed by core',
      'laser back, critical', 'laser tripped', 'radar fed by grid +1',
    ]);
  });

  it('keeps damage when lines are dropped, and prints in time order before the text ends', () => {
    const rows = bootRows([system('a'), system('b'), system('c'), system('d', [], 'critical')], 99);
    const log = bootLog(rows, 3);
    expect(log.map((l) => `${l.name} ${l.text}`)).toEqual(['a reporting', 'd tripped', 'd back, critical']);
    expect(log[2].at).toBeLessThan(BOOT_SECONDS.textEnds);
  });
});

it('counts systems and power links', () => {
  expect(bootFacts({ ship_class: 'Explorer' }, [system('a'), system('b', ['a'])])).toEqual(['Explorer', '2 systems, 1 power link found']);
  expect(bootFacts({}, [])).toEqual(['0 systems, 0 power links found']);
});

describe('bootLayout', () => {
  it.each([
    ['laptop', 1366, 768, false], ['small laptop', 1280, 720, false], ['desktop', 1920, 1080, false], ['wide', 2560, 1080, false],
    ['tablet', 1180, 820, false], ['tall tablet', 820, 1180, true], ['phone', 390, 844, true], ['phone on its side', 844, 390, true],
  ])('fits a full list of systems on a %s', (_, w, h, compact) => {
    const layout = bootLayout(w, h);
    expect(layout.compact).toBe(compact);
    expect(layout.rowX + layout.rowWidth).toBeLessThan(layout.width);
    const lastRow = layout.firstRowY + (layout.maxRows - 1) * rowPitch(layout, layout.maxRows);
    expect(lastRow).toBeLessThan(layout.height - 60);
    expect(layout.maxRows).toBeGreaterThanOrEqual(4);
  });
});

it('bends the edges in and leaves the middle alone', () => {
  const { bend } = tubeCurve(1366, 768);
  expect(bend(683, 384)).toEqual([683, 384]);
  expect(bend(683, 0)).toEqual([683, 0]);
  const [x, y] = bend(0, 0);
  expect(x).toBeGreaterThan(20);
  expect(y).toBeGreaterThan(15);
});
