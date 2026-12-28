import { describe, expect, it } from 'vitest';
import { soundsKlaxon } from './klaxon';

describe('soundsKlaxon', () => {
  it('sounds on reaching red alert or general quarters', () => {
    expect(soundsKlaxon('green', 'red')).toBe(true);
    expect(soundsKlaxon('silent_running', 'general_quarters')).toBe(true);
    expect(soundsKlaxon('red', 'general_quarters')).toBe(true);
  });

  it('stays silent for the other conditions', () => {
    expect(soundsKlaxon('red', 'green')).toBe(false);
    expect(soundsKlaxon('green', 'yellow')).toBe(false);
    expect(soundsKlaxon('red', 'silent_running')).toBe(false);
  });

  it('stays silent when nothing changed, or the condition before is not known', () => {
    expect(soundsKlaxon('red', 'red')).toBe(false);
    expect(soundsKlaxon(undefined, 'red')).toBe(false);
  });
});
