import type { Ship, SystemState, SystemStatus } from '../types';
import { getEffectiveStatus, getStatusMeta } from './status';

const STORAGE_KEY = 'booted-ship';

/**
 * Whether entering this ship plays the boot-up. The mark lives in the tab, so a refresh or a
 * console switch stays quiet, and a console opened in a new tab plays.
 */
export function shouldBoot(shipId: string): boolean {
  return (
    sessionStorage.getItem(STORAGE_KEY) !== shipId && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function markBooted(shipId: string): void {
  sessionStorage.setItem(STORAGE_KEY, shipId);
}

/** Leaving for the ship list: the next ship picked boots, even if it is the same one */
export function clearBooted(): void {
  sessionStorage.removeItem(STORAGE_KEY);
}

/** Seconds from the first frame. BootSequence.css times its ending from the same start. */
export const BOOT_SECONDS = { textEnds: 5.2, end: 6.78 };
const FIRST_BREAKER = 1;
const LAST_BREAKER = 4.42;
// Uneven gaps, repeated: evenly spaced switches look like a progress bar
const GAPS = [1.5, 1.8, 0.7, 0.4, 1.3, 0.4, 1.1, 0.5];

export interface BootRow {
  id: string;
  name: string;
  status: SystemStatus;
  /** Steps from the power source, or null when nothing feeds it and it feeds nothing */
  depth: number | null;
  /** Row that feeds this one */
  parent: number | null;
  /** Feeds besides the one that is drawn */
  otherFeeds: number;
  /** When its breaker closes */
  at: number;
  /** The breaker stays closed */
  live: boolean;
  /** Power reaches the breaker */
  fed: boolean;
}

const isLive = (status: SystemStatus) => status !== 'offline' && status !== 'destroyed';

/** Systems as a power tree, each one after what feeds it, at most `max` rows; the rest are summed up in the last row. */
export function bootRows(systems: SystemState[], max: number): BootRow[] {
  const byId = new Map(systems.map((s) => [s.id, s]));
  const feeds = (s: SystemState) => s.depends_on.filter((id) => id !== s.id && byId.has(id));
  const fedBy = (id: string) => systems.filter((s) => feeds(s)[0] === id);
  const rows: BootRow[] = [];
  const seen = new Set<string>();

  const add = (system: SystemState, depth: number | null, parent: number | null) => {
    if (seen.has(system.id)) return;
    seen.add(system.id);
    const status = getEffectiveStatus(system);
    const source = parent === null ? null : rows[parent];
    const index = rows.push({
      id: system.id,
      name: system.name,
      status,
      depth,
      parent,
      otherFeeds: Math.max(0, feeds(system).length - 1),
      at: 0,
      live: isLive(status),
      fed: source === null || (source.live && source.fed),
    }) - 1;
    if (depth !== null) fedBy(system.id).forEach((s) => add(s, depth + 1, index));
  };

  const sources = systems.filter((s) => feeds(s).length === 0);
  sources.filter((s) => fedBy(s.id).length > 0).forEach((s) => add(s, 0, null));
  // Only a loop of systems feeding each other is still missing: start it anywhere
  systems.filter((s) => feeds(s).length > 0).forEach((s) => add(s, 0, null));
  sources.forEach((s) => add(s, null, null));

  if (rows.length > max) {
    const rest = rows.splice(max - 1);
    const worst = rest.reduce((a, b) => (getStatusMeta(b.status).severity < getStatusMeta(a.status).severity ? b : a));
    rows.push({ ...worst, id: 'rest', name: `${rest.length} more systems`, depth: null, parent: null, otherFeeds: 0, fed: true });
  }

  const gaps = rows.map((_, i) => (i === 0 ? 0 : GAPS[i % GAPS.length]));
  const total = gaps.reduce((a, b) => a + b, 0) || 1;
  let passed = 0;
  rows.forEach((row, i) => {
    passed += gaps[i];
    row.at = FIRST_BREAKER + ((LAST_BREAKER - FIRST_BREAKER) * passed) / total;
  });
  return rows;
}

export interface BootLine {
  at: number;
  text: string;
  /** Printed brighter, before `text` */
  name?: string;
  /** Colours `text` */
  status?: SystemStatus;
}

/** What the computer prints as each breaker closes, oldest first. Damage is kept when there is no room for every line. */
export function bootLog(rows: BootRow[], max: number): BootLine[] {
  const lines = rows.flatMap((row): BootLine[] => {
    const { name, status } = row;
    if (!row.live) return [{ at: row.at + 0.12, name, text: 'no answer', status }];
    if (status === 'critical') {
      return [
        { at: row.at + 0.4, name, text: 'tripped', status },
        { at: row.at + 0.95, name, text: 'back, critical', status },
      ];
    }
    let text = row.depth === 0 ? 'started' : 'reporting';
    if (row.parent !== null && row.fed) {
      text = `fed by ${rows[row.parent].name}${row.otherFeeds ? ` +${row.otherFeeds}` : ''}`;
    }
    return [{ at: row.at + 0.12, name, text }];
  });
  // A late critical system would otherwise report after the console opens
  lines.forEach((line) => { line.at = Math.min(line.at, 4.58); });
  return lines
    .sort((a, b) => Number(!!b.status) - Number(!!a.status) || a.at - b.at)
    .slice(0, Math.max(0, max))
    .sort((a, b) => a.at - b.at);
}

/** "Horizon-class Explorer", "13 systems, 10 power links found" */
export function bootFacts(ship: Pick<Ship, 'ship_class'>, systems: SystemState[]): string[] {
  const links = systems.reduce((sum, s) => sum + s.depends_on.length, 0);
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
  return [ship.ship_class ?? '', `${count(systems.length, 'system')}, ${count(links, 'power link')} found`].filter(Boolean);
}

export interface BootLayout {
  /** Screen pixels per drawing unit */
  scale: number;
  width: number;
  height: number;
  /** Too narrow for the log beside the systems */
  compact: boolean;
  top: number;
  textX: number;
  rowX: number;
  rowWidth: number;
  firstRowY: number;
  maxRows: number;
  /** Where the power tree starts */
  treeX: number;
}

const ROW_PITCH = 45;
const MIN_PITCH = 33;

/** The drawing is 768 units tall. It never shrinks below 0.8, so small screens get fewer rows, not tiny text. */
export function bootLayout(screenWidth: number, screenHeight: number): BootLayout {
  const scale = Math.max(0.8, Math.min(screenWidth / 1366, screenHeight / 768));
  const width = screenWidth / scale;
  const height = screenHeight / scale;
  const compact = width < 1200;
  const top = compact ? 0 : Math.max(0, (height - 768) / 2);
  const rowX = compact ? 150 : width - 516;
  const firstRowY = top + (compact ? 210 : 112);
  return {
    scale, width, height, compact, top, rowX, firstRowY,
    textX: compact ? 48 : 88,
    rowWidth: compact ? width - rowX - 34 : 470,
    // Below the last row: the ship's last log entry when compact, else only the curved edge
    maxRows: Math.max(1, Math.floor((height - firstRowY - (compact ? 150 : 70)) / MIN_PITCH) + 1),
    treeX: compact ? 40 : width * 0.366,
  };
}

/** Distance between rows: the full pitch, or less when there are many */
export function rowPitch(layout: BootLayout, count: number): number {
  const room = layout.height - layout.firstRowY - (layout.compact ? 150 : 70);
  return Math.max(MIN_PITCH, Math.min(ROW_PITCH, room / Math.max(1, count - 1)));
}

type Point = [number, number];

/** Bends a flat drawing like the glass of an old tube: the middle stays, the edges pull in, corners most */
export function tubeCurve(width: number, height: number) {
  const cx = width / 2;
  const cy = height / 2;
  const n = (v: number) => v.toFixed(1);
  const bend = (x: number, y: number): Point => {
    const u = (x - cx) / cx;
    const v = (y - cy) / cy;
    return [cx + cx * u * (1 - 0.05 * v * v), cy + cy * v * (1 - 0.065 * u * u)];
  };
  const path = (points: Point[]) => `M${points.map(([x, y]) => bend(x, y).map(n).join(' ')).join('L')}`;
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    path(Array.from({ length: 13 }, (_, i): Point => [x1 + ((x2 - x1) * i) / 12, y1 + ((y2 - y1) * i) / 12]));
  /** CSS transform that lays a straight box along the curve (transform-origin 0 50%) */
  const lay = (x: number, y: number, w: number, h: number) => {
    const middle = y + h / 2;
    const a = bend(x, middle);
    const b = bend(x + w, middle);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const turn = ((Math.atan2(dy, dx) * 180) / Math.PI).toFixed(3);
    return `translate(${n(a[0] - x)}px, ${n(a[1] - middle)}px) rotate(${turn}deg) scaleX(${(Math.hypot(dx, dy) / w).toFixed(4)})`;
  };
  const outline = () => {
    const r = 54;
    const [left, top, right, bottom] = [3, 3, width - 3, height - 3];
    const corners: [number, number, number][] = [
      [right - r, top + r, -90], [right - r, bottom - r, 0], [left + r, bottom - r, 90], [left + r, top + r, 180],
    ];
    const arcs = corners.map(([x, y, from]) =>
      Array.from({ length: 9 }, (_, i): Point => {
        const angle = ((from + i * 11.25) * Math.PI) / 180;
        return [x + r * Math.cos(angle), y + r * Math.sin(angle)];
      }),
    );
    // The straight edges need points along them too, or they would stay straight
    const points = arcs.flatMap((arc, i) => {
      const [x, y] = arc[8];
      const [nx, ny] = arcs[(i + 1) % 4][0];
      return [...arc, ...Array.from({ length: 13 }, (_, j): Point => [x + ((nx - x) * (j + 1)) / 14, y + ((ny - y) * (j + 1)) / 14])];
    });
    return `${path(points)}Z`;
  };
  const scanLines = () =>
    Array.from({ length: Math.ceil(height / 4) + 1 }, (_, i) => {
      const v = i * 4 - cy;
      const edge = n(cy + v * 0.935);
      return `M0 ${edge}Q${n(cx)} ${n(cy + v * 1.065)} ${n(width)} ${edge}`;
    }).join('');
  return { bend, line, lay, outline, scanLines };
}
