/**
 * Shared timer duration formatting.
 *
 * Call sites intentionally differ in presentation (the player timer bar pads
 * minutes, the compact GM floater does not, the widget pads hours, the admin
 * table uses words), so those differences are options rather than copies.
 */

export interface DurationFormatOptions {
  /**
   * 'clock'   → `MM:SS` / `H:MM:SS` (default)
   * 'verbose' → `1h 2m 3s` / `2m 3s` / `3s`
   */
  style?: 'clock' | 'verbose';
  /** Clock style: zero-pad minutes when there are no hours (`05:09` vs `5:09`). Default true. */
  padMinutes?: boolean;
  /** Clock style: zero-pad the hour field (`01:02:03` vs `1:02:03`). Default false. */
  padHours?: boolean;
  /** Clock style: always render the hour field, even when zero. Default false. */
  forceHours?: boolean;
  /** Text returned when a countdown has run out. Default `00:00` (`Expired` for verbose). */
  expiredText?: string;
}

const pad2 = (n: number) => n.toString().padStart(2, '0');

function formatSeconds(totalSeconds: number, prefix: string, opts: DurationFormatOptions): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (opts.style === 'verbose') {
    if (hours > 0) return `${prefix}${hours}h ${minutes}m ${seconds}s`;
    if (minutes > 0) return `${prefix}${minutes}m ${seconds}s`;
    return `${prefix}${seconds}s`;
  }

  const { padMinutes = true, padHours = false, forceHours = false } = opts;
  if (hours > 0 || forceHours) {
    return `${prefix}${padHours ? pad2(hours) : hours}:${pad2(minutes)}:${pad2(seconds)}`;
  }
  return `${prefix}${padMinutes ? pad2(minutes) : minutes}:${pad2(seconds)}`;
}

/** Format milliseconds remaining on a countdown (rounds up to the next second). */
export function formatRemainingMs(ms: number, opts: DurationFormatOptions = {}): string {
  if (ms <= 0) return opts.expiredText ?? (opts.style === 'verbose' ? 'Expired' : '00:00');
  return formatSeconds(Math.ceil(ms / 1000), '', opts);
}

/** Format milliseconds elapsed on a count-up timer, prefixed with `+` (rounds down). */
export function formatElapsedMs(ms: number, opts: DurationFormatOptions = {}): string {
  if (ms < 0) return opts.style === 'verbose' ? '+0s' : '+00:00';
  return formatSeconds(Math.floor(ms / 1000), '+', opts);
}

/** Reference "now" for a timer: the pause instant when paused, otherwise the wall clock. */
function timerNow(pausedAt?: string | null): number {
  return pausedAt ? new Date(pausedAt).getTime() : Date.now();
}

/** Format time remaining until `endTime` (frozen at `pausedAt` when paused). */
export function formatRemaining(
  endTime: string,
  pausedAt?: string | null,
  opts?: DurationFormatOptions,
): string {
  return formatRemainingMs(new Date(endTime).getTime() - timerNow(pausedAt), opts);
}

/** Format time elapsed since `startTime` (frozen at `pausedAt` when paused). */
export function formatElapsed(
  startTime: string,
  pausedAt?: string | null,
  opts?: DurationFormatOptions,
): string {
  return formatElapsedMs(timerNow(pausedAt) - new Date(startTime).getTime(), opts);
}

/** An entry counts from when players got it, which can be long after the GM wrote it. */
export function sentAt(event: { created_at: string; transmitted_at?: string | null }): string {
  return event.transmitted_at ?? event.created_at;
}

/** How long ago something happened: `Just now`, `2m ago`, `3h ago`, `1d ago`. */
export function formatTimeAgo(timestamp: string): string {
  const minutes = Math.floor((Date.now() - new Date(timestamp).getTime()) / 60000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days > 0) return `${days}d ago`;
  if (hours > 0) return `${hours}h ago`;
  if (minutes > 0) return `${minutes}m ago`;
  return 'Just now';
}

/** The length of something that is over or needs no seconds: `3 h 5 min`, `56 min`, `Under 1 min`. */
export function formatLength(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return 'Under 1 min';
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

/** `Dec 14`, with the year when it isn't this one. */
export function formatDay(timestamp: string): string {
  const day = new Date(timestamp);
  const year = day.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return day.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year });
}

/** `9:40 PM`, or as the reader's own language writes it. */
export function formatClock(timestamp: string): string {
  return new Date(timestamp).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}
