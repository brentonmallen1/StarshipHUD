import { describe, expect, it } from 'vitest';
import type { GameSession, RecapRequest } from '../types';
import { campaignLog, requestState, sessionName } from './recap';

describe('sessionName', () => {
  it('leaves the title out when there is none', () => {
    expect(sessionName({ number: 3, title: 'Salvage Rights' })).toBe('Session 3: Salvage Rights');
    expect(sessionName({ number: 3, title: null })).toBe('Session 3');
  });
});

describe('campaignLog', () => {
  it('holds only what was shared, in the same order', () => {
    const sessions = [
      { number: 3, shared_at: null },
      { number: 2, shared_at: '2026-01-02T00:00:00Z' },
      { number: 1, shared_at: '2026-01-05T00:00:00Z' },
    ] as GameSession[];
    expect(campaignLog(sessions).map((session) => session.number)).toEqual([2, 1]);
    expect(campaignLog(undefined)).toEqual([]);
  });
});

describe('requestState', () => {
  const sent = { created_at: '2026-01-01T20:00:00Z', received: null, error: null } as RecapRequest;
  const after = (minutes: number) => Date.parse(sent.created_at) + minutes * 60_000;

  it.each([
    [{ received: 'Last time' }, 1, 'answered'],
    [{ error: '500' }, 1, 'failed'],
    [{}, 5, 'waiting'],
    [{}, 7, 'lost'],
  ])('%o after %d minutes is %s', (outcome, minutes, state) => {
    expect(requestState({ ...sent, ...outcome }, after(minutes))).toBe(state);
  });
});
