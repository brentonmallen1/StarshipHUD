import { useEffect, useRef } from 'react';
import { useScenarioRuns } from '../hooks/useShipData';
import { useAudioPlayer } from '../contexts/AudioPlayerContext';
import { useShipContext } from '../contexts/ShipContext';
import { useIsGM } from '../contexts/RoleContext';
import type { AudioCommand } from '../types';

/**
 * Plays the sounds of scenarios on GM screens.
 *
 * It follows the event log instead of the response to a click, because a timer
 * can run a scenario on the server with nobody clicking anything.
 */
export function ScenarioAudio() {
  const { shipId } = useShipContext();
  const isGM = useIsGM();
  const { data: runs, isFetchedAfterMount } = useScenarioRuns(isGM);
  const { play, stop } = useAudioPlayer();
  const seen = useRef<{ shipId: string | null; ids: Set<string> } | null>(null);

  useEffect(() => {
    // Runs from before this screen opened stay silent, also those missing from a remembered list
    if (!runs || !isFetchedAfterMount) return;
    if (seen.current?.shipId !== shipId) {
      seen.current = { shipId, ids: new Set(runs.map((run) => run.id)) };
      return;
    }
    const { ids } = seen.current;
    // Newest first from the API; play in the order they happened
    for (const run of runs.filter((r) => !ids.has(r.id)).reverse()) {
      ids.add(run.id);
      for (const command of (run.data.audio_commands ?? []) as AudioCommand[]) {
        if (command.command === 'stop') stop();
        else if (command.audio_url) play(command.audio_url, { loop: command.loop, name: command.name });
      }
    }
  }, [runs, isFetchedAfterMount, shipId, play, stop]);

  return null;
}
