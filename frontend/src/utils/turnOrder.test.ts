import { describe, expect, it } from 'vitest';
import type { TurnOrder } from '../types';
import { turnsFromNow, turnsUntil } from './turnOrder';

/** `*` marks who acts, `!` who has acted */
const order = (...names: string[]): TurnOrder => {
  const entries = names.map((text) => {
    const name = text.replace(/[*!]/, '');
    return { id: name, name, side: 'unknown' as const, hidden: false, acted: text.startsWith('!') };
  });
  const now = names.find((text) => text.startsWith('*'));
  return { active: true, round: 1, current_id: now ? now.slice(1) : null, entries };
};
const ahead = (o: TurnOrder) => turnsFromNow(o).ahead.map((entry) => entry.name);

describe('turnsFromNow', () => {
  it('continues past the end of the round', () => {
    const turns = turnsFromNow(order('!Pilot', '!Raider', '*Gunner', 'Medic'));
    expect(turns.now?.name).toBe('Gunner');
    expect(turns.ahead.map((entry) => entry.name)).toEqual(['Medic', 'Pilot', 'Raider']);
    expect(turns.newRoundId).toBe('Pilot');
  });

  it('has no new round ahead while the first one acts', () => {
    expect(turnsFromNow(order('*Pilot', 'Raider')).newRoundId).toBeNull();
  });

  it('puts the first who has not acted next while someone hidden acts', () => {
    const o = order('!Pilot', 'Gunner', 'Medic');
    expect(turnsFromNow(o).now).toBeNull();
    expect(ahead(o)).toEqual(['Gunner', 'Medic', 'Pilot']);
  });

  it('starts the next round when someone hidden acts last', () => {
    const o = order('!Pilot', '!Gunner');
    expect(ahead(o)).toEqual(['Pilot', 'Gunner']);
    expect(turnsFromNow(o).newRoundId).toBe('Pilot');
  });

  it('handles an order without anyone in it', () => {
    expect(turnsFromNow(order())).toEqual({ now: null, ahead: [], newRoundId: null });
  });
});

describe('turnsUntil', () => {
  const turns = turnsFromNow(order('!Pilot', '*Raider', 'Gunner'));
  it.each([['Raider', 0], ['Gunner', 1], ['Pilot', 2], ['Nobody', null], [null, null]])('%s: %s', (name, expected) => {
    expect(turnsUntil(turns, name)).toBe(expected);
  });
});
