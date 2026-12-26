import { useState, useEffect, useRef } from 'react';
import { useTimers } from '../../hooks/useShipData';
import { usePauseTimer, useResumeTimer, useTriggerTimer } from '../../hooks/mutations/useTimerMutations';
import type { Timer } from '../../types';
import './GmTimerFloating.css';
import { formatRemaining, formatElapsed } from '../../utils/time';

const STORAGE_KEY = 'gm-timer-floating-collapsed';

/** The floater is space-constrained, so minutes aren't zero-padded (`5:09`). */
const COMPACT_CLOCK = { padMinutes: false } as const;

/**
 * Check if timer has actually run (advanced from starting position)
 * Used to determine if we should show "Paused" styling
 */
function hasTimerRun(timer: Timer): boolean {
  if (timer.direction === 'countup') {
    // Countup: has run if elapsed time > 0
    if (!timer.start_time) return false;
    const now = timer.paused_at ? new Date(timer.paused_at).getTime() : Date.now();
    const elapsed = now - new Date(timer.start_time).getTime();
    return elapsed > 0;
  } else {
    // Countdown: has run if remaining time < original duration
    if (!timer.end_time || !timer.created_at) return false;
    const originalDuration = new Date(timer.end_time).getTime() - new Date(timer.created_at).getTime();
    const now = timer.paused_at ? new Date(timer.paused_at).getTime() : Date.now();
    const remaining = new Date(timer.end_time).getTime() - now;
    return remaining < originalDuration;
  }
}

interface TimerRowProps {
  timer: Timer;
}

function TimerRow({ timer }: TimerRowProps) {
  const [, setTick] = useState(0);
  const intervalRef = useRef<number | null>(null);
  const pauseTimer = usePauseTimer();
  const resumeTimer = useResumeTimer();
  const triggerTimer = useTriggerTimer();

  // Update every second
  useEffect(() => {
    if (timer.paused_at) return;

    intervalRef.current = window.setInterval(() => {
      setTick(t => t + 1);
    }, 1000);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [timer.paused_at]);

  const isCountdown = timer.direction === 'countdown';
  const timeStr = isCountdown && timer.end_time
    ? formatRemaining(timer.end_time, timer.paused_at, COMPACT_CLOCK)
    : timer.start_time
      ? formatElapsed(timer.start_time, timer.paused_at, COMPACT_CLOCK)
      : '--:--';

  const isExpired = !!(isCountdown && timer.end_time && !timer.paused_at
    && new Date(timer.end_time).getTime() <= Date.now());

  // Only show paused state if timer has actually run (not just created and sitting at start)
  const isPaused = !!timer.paused_at && hasTimerRun(timer);

  const handlePauseResume = () => {
    // A new or reset timer is paused at its start, so check paused_at, not the "Paused" styling
    if (timer.paused_at) {
      resumeTimer.mutate(timer.id);
    } else {
      pauseTimer.mutate(timer.id);
    }
  };

  const handleTrigger = () => {
    if (confirm(`Trigger "${timer.label}" now?`)) {
      triggerTimer.mutate(timer.id);
    }
  };

  return (
    <div className={`gm-timer-row timer-${timer.severity} ${isPaused ? 'paused' : ''} ${isExpired ? 'expired' : ''}`}>
      <div className="gm-timer-info">
        <span className="gm-timer-label">{timer.label}</span>
        <span className="gm-timer-time">{timeStr}</span>
      </div>
      <div className="gm-timer-actions">
        <button
          className="gm-timer-btn"
          onClick={handlePauseResume}
          title={timer.paused_at ? 'Resume' : 'Pause'}
          disabled={isExpired}
        >
          {timer.paused_at ? '▶' : '⏸'}
        </button>
        {isCountdown && (
          <button
            className="gm-timer-btn trigger"
            onClick={handleTrigger}
            title="Trigger Now"
            disabled={!!timer.fired_at || triggerTimer.isPending}
          >
            ⚡
          </button>
        )}
      </div>
    </div>
  );
}

export function GmTimerFloating() {
  const { data: timers } = useTimers(undefined, { gmOnly: true });
  const [isCollapsed, setIsCollapsed] = useState(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === 'true';
  });
  const prevCountRef = useRef(0);

  // Filter to active timers
  const activeTimers = (timers ?? []).filter(timer => {
    if (timer.direction === 'countup') return true;
    if (!timer.end_time) return false;
    if (timer.paused_at) return true;
    // At zero, keep a timer whose scenario still waits for the GM
    if (timer.scenario_id && !timer.fired_at) return true;
    return new Date(timer.end_time).getTime() > Date.now();
  });

  // Auto-expand when new timer is added
  useEffect(() => {
    if (activeTimers.length > prevCountRef.current && prevCountRef.current > 0) {
      setIsCollapsed(false);
    }
    prevCountRef.current = activeTimers.length;
  }, [activeTimers.length]);

  // Save collapsed state
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, String(isCollapsed));
  }, [isCollapsed]);

  // Check if any timer is critical (for pulsing badge)
  const hasCritical = activeTimers.some(t => {
    if (t.severity === 'critical') return true;
    // Also pulse if countdown is < 30 seconds
    if (t.direction === 'countdown' && t.end_time && !t.paused_at) {
      const remaining = new Date(t.end_time).getTime() - Date.now();
      return remaining < 30000 && remaining > 0;
    }
    return false;
  });

  if (activeTimers.length === 0) {
    return null;
  }

  return (
    <div className={`gm-timer-floating ${isCollapsed ? 'collapsed' : 'expanded'}`}>
      <button
        className={`gm-timer-toggle ${hasCritical ? 'pulsing' : ''}`}
        onClick={() => setIsCollapsed(!isCollapsed)}
        title={isCollapsed ? 'Expand timers' : 'Collapse timers'}
      >
        <span className="gm-timer-icon">⏱</span>
        <span className="gm-timer-badge">{activeTimers.length}</span>
        
      </button>

      {!isCollapsed && (
        <div className="gm-timer-list">
          <div className="gm-timer-header">
            <span>GM Timers</span>
            <button
              className="gm-timer-collapse-btn"
              onClick={() => setIsCollapsed(true)}
              title="Collapse"
            >
              ✕
            </button>
          </div>
          {activeTimers.map(timer => (
            <TimerRow key={timer.id} timer={timer} />
          ))}
        </div>
      )}
    </div>
  );
}
