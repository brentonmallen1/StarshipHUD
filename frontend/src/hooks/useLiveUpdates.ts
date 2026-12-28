import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';

// Shared connection state so polling hooks can back off while the stream is up
let connected = false;

// While the change stream is up, polling is only a safety net
export const LIVE_FALLBACK_POLL_MS = 30000;

/** refetchInterval that polls at `ms` only while the live stream is down. */
export function livePoll(ms: number): () => number {
  return () => (connected ? Math.max(ms, LIVE_FALLBACK_POLL_MS) : ms);
}

/** Query key of useReportScreen, which repeats with each keepalive */
export const SCREEN_REPORT_KEY = 'screen-report';

const REOPEN_MIN_MS = 3000;
const REOPEN_MAX_MS = 30000;
// The server sends a keepalive every 15 s, so this much silence means the
// connection died without the browser noticing (a dropped Wi-Fi link does this)
const SILENCE_MS = 40000;

/**
 * Subscribe to the ship's server-sent change stream and refetch active
 * queries whenever the backend reports a mutation, so GM actions show up on
 * player screens immediately. Polling stays on as a fallback.
 */
export function useLiveUpdates(shipId: string | undefined) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!shipId || typeof EventSource === 'undefined') return;

    let source: EventSource;
    let missedChanges = false;
    let reopenDelay = REOPEN_MIN_MS;
    let reopenTimer: number | undefined;
    let silenceTimer: number | undefined;

    // ShipLayout's heartbeat decides whether the signal is lost; ask it now
    const checkSignal = () => queryClient.invalidateQueries({ queryKey: ['ship', shipId] });

    const heard = () => {
      window.clearTimeout(silenceTimer);
      silenceTimer = window.setTimeout(() => {
        dropped();
        reopen();
      }, SILENCE_MS);
    };
    const dropped = () => {
      window.clearTimeout(silenceTimer);
      missedChanges = true;
      connected = false;
      checkSignal();
    };
    const reopen = () => {
      source.close();
      window.clearTimeout(reopenTimer);
      reopenTimer = window.setTimeout(open, reopenDelay);
      reopenDelay = Math.min(reopenDelay * 2, REOPEN_MAX_MS);
    };
    const open = () => {
      source = new EventSource(`/api/live/${shipId}`);
      source.onopen = () => {
        connected = true;
        reopenDelay = REOPEN_MIN_MS;
        heard();
        if (missedChanges) queryClient.invalidateQueries();
        missedChanges = false;
      };
      source.onerror = () => {
        dropped();
        // The browser retries a broken connection, but gives up for good on an
        // HTTP error such as the proxy's 502 while the backend restarts
        if (source.readyState === EventSource.CLOSED) reopen();
      };
      source.addEventListener('keepalive', () => {
        heard();
        // From here and not from a timer, which browsers slow down in a tab behind another
        queryClient.invalidateQueries({ queryKey: [SCREEN_REPORT_KEY] });
      });
      source.addEventListener('change', () => {
        heard();
        queryClient.invalidateQueries();
      });
    };

    open();
    window.addEventListener('offline', checkSignal);
    window.addEventListener('online', checkSignal);

    return () => {
      window.removeEventListener('offline', checkSignal);
      window.removeEventListener('online', checkSignal);
      window.clearTimeout(reopenTimer);
      window.clearTimeout(silenceTimer);
      source.close();
      connected = false;
    };
  }, [shipId, queryClient]);
}
