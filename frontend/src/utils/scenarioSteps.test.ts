import { describe, expect, it } from 'vitest';
import type { RunningScenario, ScenarioAction } from '../types';
import { countActions, formatClock, timeToNextStep, waitEndsAt } from './scenarioSteps';

const actions: ScenarioAction[] = [
  { type: 'emit_event' },
  { type: 'wait', value: 5 },
  { type: 'set_posture', value: 'red' },
  { type: 'wait', value: 30 },
  { type: 'stop_audio' },
];

describe('scenario steps', () => {
  it('counts actions without the waits', () => {
    expect(countActions(actions)).toBe(3);
  });

  it('adds up the waits before a step', () => {
    expect(waitEndsAt(actions, 1)).toBe(5);
    expect(waitEndsAt(actions, 3)).toBe(35);
  });

  it('treats a wait that is being typed as zero', () => {
    expect(waitEndsAt([{ type: 'wait' }, { type: 'wait', value: 4 }], 1)).toBe(4);
  });

  it('writes times as a clock', () => {
    expect([0, 35, 65, 3600].map(formatClock)).toEqual(['0:00', '0:35', '1:05', '1:00:00']);
  });

  it('counts down to the next step and stops at zero', () => {
    const run = { next_at: '2026-01-01T00:00:35Z' } as RunningScenario;
    const at = (iso: string) => timeToNextStep(run, new Date(iso).getTime());
    expect(at('2026-01-01T00:00:22.500Z')).toBe('0:13');
    expect(at('2026-01-01T00:00:36Z')).toBe('0:00');
    expect(timeToNextStep({ next_at: null } as RunningScenario, 0)).toBeNull();
  });
});
