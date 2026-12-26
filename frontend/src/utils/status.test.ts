import { describe, expect, it } from 'vitest';
import type { SystemStatus } from '../types';
import { STATUS_META, STATUS_ORDER, getEffectiveStatus, getStatusMeta } from './status';

describe('status', () => {
  it('lists statuses from best to worst, offline last', () => {
    expect(STATUS_ORDER).toEqual([
      'optimal', 'operational', 'degraded', 'compromised', 'critical', 'destroyed', 'offline',
    ]);
  });

  it('ranks offline as better than degraded, like the server does', () => {
    const worstFirst = [...STATUS_ORDER].sort((a, b) => STATUS_META[a].severity - STATUS_META[b].severity);
    expect(worstFirst).toEqual([
      'destroyed', 'critical', 'compromised', 'degraded', 'offline', 'operational', 'optimal',
    ]);
  });

  it('shows an unknown status as offline', () => {
    expect(getStatusMeta('fully_operational').label).toBe('Offline');
    expect(getStatusMeta(null).label).toBe('Offline');
  });

  it('prefers the status a failing parent imposes', () => {
    const system = (status: SystemStatus, effective_status?: SystemStatus) => ({ status, effective_status });
    expect(getEffectiveStatus(system('optimal', 'critical'))).toBe('critical');
    expect(getEffectiveStatus(system('degraded'))).toBe('degraded');
    expect(getEffectiveStatus(undefined, 'operational')).toBe('operational');
  });
});
