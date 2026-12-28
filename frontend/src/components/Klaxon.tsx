import { useEffect, useRef } from 'react';
import { useIsGM } from '../contexts/RoleContext';
import { useShipContext } from '../contexts/ShipContext';
import { useToast } from '../contexts/ToastContext';
import { usePosture } from '../hooks/useShipData';
import { isKlaxonOn, playKlaxon, soundsKlaxon } from '../utils/klaxon';
import type { Posture } from '../types';

/**
 * Sounds the alarm on GM screens when the ship goes to red alert or general quarters.
 *
 * GM screens only: several consoles in one room would play it slightly out of time.
 */
export function Klaxon() {
  const { shipId } = useShipContext();
  const isGM = useIsGM();
  const { data, isFetchedAfterMount } = usePosture();
  const { addToast } = useToast();
  const last = useRef<{ shipId: string | null; posture: Posture } | null>(null);
  // Coming back to a ship first shows its remembered condition; a change since then is old news too
  const posture = isFetchedAfterMount ? data?.posture : undefined;

  useEffect(() => {
    if (!posture) return;
    // The condition a screen opens on is old news, so it stays silent
    const before = last.current?.shipId === shipId ? last.current.posture : undefined;
    last.current = { shipId, posture };
    if (!isGM || !isKlaxonOn() || !soundsKlaxon(before, posture)) return;
    playKlaxon().catch((err: Error) => {
      if (err.name === 'AbortError') return;
      addToast({
        type: 'error',
        message:
          err.name === 'NotAllowedError'
            ? 'The browser blocked the red alert klaxon: click anywhere on this page once to allow sound'
            : 'The red alert klaxon could not be played',
      });
    });
  }, [posture, shipId, isGM, addToast]);

  return null;
}
