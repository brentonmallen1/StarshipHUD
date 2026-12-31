import { useEffect, useState } from 'react';

/** The current time in ms, renewed while `active`: by default four times a second, so a countdown never skips one. */
export function useNow(active: boolean, everyMs = 250): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(interval);
  }, [active, everyMs]);
  return now;
}
