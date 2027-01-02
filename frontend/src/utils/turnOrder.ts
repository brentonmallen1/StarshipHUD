import type { ThreatLevel, TurnEntry, TurnOrder } from '../types';

export const SIDE_LABELS: Record<ThreatLevel, string> = {
  friendly: 'Friendly',
  neutral: 'Neutral',
  suspicious: 'Suspicious',
  hostile: 'Hostile',
  unknown: 'Unknown',
};

export interface Turns {
  /** Who acts, or null when it is someone this screen may not see */
  now: TurnEntry | null;
  /** Everyone else, soonest first */
  ahead: TurnEntry[];
  /** The one in `ahead` whose turn starts the next round */
  newRoundId: string | null;
}

/** The order from this moment on, across the end of the round */
export function turnsFromNow({ entries, current_id }: TurnOrder): Turns {
  const at = entries.findIndex((entry) => entry.id === current_id);
  // While someone hidden acts, the first who hasn't acted comes next, or else the next round's first
  const start = at >= 0 ? at : Math.max(0, entries.findIndex((entry) => !entry.acted));
  const rotated = [...entries.slice(start), ...entries.slice(0, start)];
  const now = at >= 0 ? entries[at] : null;
  const ahead = now ? rotated.slice(1) : rotated;
  const first = entries[0];
  const wraps = first && first !== now && (start > 0 || first.acted);
  return { now, ahead, newRoundId: wraps ? first.id : null };
}

/** How many turns until `name` acts: 0 is now, 1 is on deck. Null when they aren't in the order */
export function turnsUntil(turns: Turns, name: string | null): number | null {
  if (name === null) return null;
  if (turns.now?.name === name) return 0;
  const index = turns.ahead.findIndex((entry) => entry.name === name);
  return index < 0 ? null : index + 1;
}

const nameKey = (shipId: string) => `turn-name:${shipId}`;

/** The character of the player at this device, by name, because entries are made new for every fight */
export function getTurnName(shipId: string): string | null {
  return localStorage.getItem(nameKey(shipId));
}

export function saveTurnName(shipId: string, name: string | null): void {
  if (name === null) localStorage.removeItem(nameKey(shipId));
  else localStorage.setItem(nameKey(shipId), name);
}
