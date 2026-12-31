import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatElapsed, formatElapsedMs, formatLength, formatRemaining, formatRemainingMs, formatTimeAgo, sentAt } from './time';

describe('timer text', () => {
  it('rounds a countdown up, so it shows 00:01 until it is really over', () => {
    expect(formatRemainingMs(1)).toBe('00:01');
    expect(formatRemainingMs(0)).toBe('00:00');
    expect(formatRemainingMs(-1, { style: 'verbose' })).toBe('Expired');
  });

  it('rounds a count-up down', () => {
    expect(formatElapsedMs(1999)).toBe('+00:01');
  });

  it('shows hours only when there are some, unless asked', () => {
    expect(formatRemainingMs(309_000)).toBe('05:09');
    expect(formatRemainingMs(309_000, { padMinutes: false })).toBe('5:09');
    expect(formatRemainingMs(309_000, { forceHours: true, padHours: true })).toBe('00:05:09');
    expect(formatRemainingMs(3_723_000)).toBe('1:02:03');
    expect(formatRemainingMs(3_723_000, { style: 'verbose' })).toBe('1h 2m 3s');
  });

  it('stands still while paused', () => {
    const paused = '2026-01-01T00:01:00Z';
    expect(formatRemaining('2026-01-01T00:03:00Z', paused)).toBe('02:00');
    expect(formatElapsed('2026-01-01T00:00:00Z', paused)).toBe('+01:00');
  });
});

describe('length', () => {
  it.each([
    [59, 'Under 1 min'],
    [60, '1 min'],
    [3599, '59 min'],
    [3600, '1 h 0 min'],
    [12_059, '3 h 20 min'],
  ])('writes %d seconds as %s', (seconds, text) => expect(formatLength(seconds)).toBe(text));
});

describe('time ago', () => {
  afterEach(() => vi.useRealTimers());

  it('uses the largest whole unit', () => {
    vi.useFakeTimers({ now: new Date('2026-01-03T12:00:00Z') });
    expect(formatTimeAgo('2026-01-03T11:59:01Z')).toBe('Just now');
    expect(formatTimeAgo('2026-01-03T11:58:00Z')).toBe('2m ago');
    expect(formatTimeAgo('2026-01-03T09:30:00Z')).toBe('2h ago');
    expect(formatTimeAgo('2026-01-02T11:00:00Z')).toBe('1d ago');
  });
});

describe('sentAt', () => {
  it('is when players got an entry that was written earlier', () => {
    const written = '2026-01-01T18:00:00Z';
    expect(sentAt({ created_at: written, transmitted_at: '2026-01-01T20:00:00Z' })).toBe('2026-01-01T20:00:00Z');
    expect(sentAt({ created_at: written, transmitted_at: null })).toBe(written);
  });
});
