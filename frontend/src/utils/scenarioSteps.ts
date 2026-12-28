import type { RunningScenario, ScenarioAction } from '../types';
import { formatRemainingMs } from './time';

export const isWait = (action: ScenarioAction) => action.type === 'wait';

/** How many actions change something; waits only time them. */
export const countActions = (actions: ScenarioAction[]) => actions.filter((a) => !isWait(a)).length;

/** Seconds from the start of the scenario to the end of the wait at `index`. */
export const waitEndsAt = (actions: ScenarioAction[], index: number) =>
  actions.slice(0, index + 1).reduce((total, a) => total + (isWait(a) ? Number(a.value) || 0 : 0), 0);

/** `0:35`, `12:05`, `1:00:00` */
export const formatClock = (seconds: number) =>
  formatRemainingMs(seconds * 1000, { padMinutes: false, expiredText: '0:00' });

/** Time to the next step; `0:00` while the server runs it. */
export const timeToNextStep = (run: RunningScenario, now: number) =>
  run.next_at ? formatClock((new Date(run.next_at).getTime() - now) / 1000) : null;
