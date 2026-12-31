import { describe, expect, it } from 'vitest';
import type { GameSession, RecapRequest } from '../types';
import { campaignLog, recapRows, requestState, sessionName } from './recap';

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

describe('recapRows', () => {
  it('keeps paragraphs whole and drops empty lines', () => {
    expect(recapRows('One. Two.\n\n \nThree.\n', 400)).toEqual([
      { text: 'One. Two.', endsParagraph: true },
      { text: 'Three.', endsParagraph: true },
    ]);
  });

  it.each([
    ['sentences', 'The ship drifted on. '.repeat(50).trim(), /\.$/],
    ['one endless sentence', 'and then '.repeat(120).trim(), /(and|then)$/],
    ['no spaces at all', 'x'.repeat(1000), /x$/],
  ])('splits a long paragraph of %s without losing any of it', (_, paragraph, end) => {
    const rows = recapRows(paragraph, 400);
    expect(rows.length).toBeGreaterThan(2);
    for (const row of rows) {
      expect(row.text.length).toBeLessThanOrEqual(400);
      expect(row.text).toMatch(end);
    }
    expect(rows.map((row) => row.endsParagraph).indexOf(true)).toBe(rows.length - 1);
    expect(rows.map((row) => row.text).join('').replace(/ /g, '')).toBe(paragraph.replace(/ /g, ''));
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
