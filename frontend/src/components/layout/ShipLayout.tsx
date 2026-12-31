import { useEffect } from 'react';
import { Navigate, Outlet, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { shipsApi, isApiError } from '../../services/api';
import { ShipContext } from '../../contexts/ShipContext';
import { useLiveUpdates } from '../../hooks/useLiveUpdates';
import { AudioPlayerProvider } from '../../contexts/AudioPlayerContext';
import { SignalLostContext } from '../../contexts/SignalLostContext';
import { ScenarioAudio } from '../ScenarioAudio';
import { Klaxon } from '../Klaxon';
import { ConsoleOffline } from '../ui/ConsoleOffline';
import { isViewscreen } from '../../utils/viewscreen';
import './Layout.css';
import { D20Loader } from '../ui/D20Loader';

// A request on a dead Wi-Fi link can hang for minutes instead of failing
const HEARTBEAT_TIMEOUT_MS = 5000;

/**
 * Layout wrapper that provides ship context from URL params.
 * All ship-scoped routes are children of this layout.
 */
export function ShipLayout() {
  const { shipId } = useParams<{ shipId: string }>();
  useLiveUpdates(shipId);

  const {
    data: ship,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['ship', shipId],
    queryFn: () => shipsApi.get(shipId!, AbortSignal.timeout(HEARTBEAT_TIMEOUT_MS)),
    enabled: !!shipId,
    // Doubles as a connectivity heartbeat; ship metadata itself rarely changes
    // and while the signal is lost, check often enough to clear the notice quickly
    refetchInterval: (query) => (query.state.error ? 3000 : 10000),
    retry: (failureCount, err) => !isApiError(err, 404) && failureCount < 2,
    retryDelay: 1000,
  });

  // Apply the ship's GM-chosen theme preset (styles/themes.css) to the whole app
  const themePreset = ship?.theme_preset;
  useEffect(() => {
    if (!themePreset || themePreset === 'baseline') return;
    document.documentElement.dataset.theme = themePreset;
    return () => {
      delete document.documentElement.dataset.theme;
    };
  }, [themePreset]);

  // Invalid/deleted ship, or never managed to load it. A failed background
  // refetch keeps the cached ship and shows the signal-lost notice instead,
  // so a backend restart mid-scene doesn't eject every player.
  if (!shipId || isApiError(error, 404) || (error && !ship)) {
    // The ship list would show the GM's other ships on the TV
    return isViewscreen() ? <ConsoleOffline title="No signal" description="This ship can't be reached." /> : <Navigate to="/ships" replace />;
  }

  // Loading state
  if (isLoading) {
    return (
      <div className="app-container loading-layout">
        <div className="loading-ship">
          <D20Loader size={120} speed={3.4} />
          <span>Connecting to ship systems...</span>
        </div>
      </div>
    );
  }

  return (
    <ShipContext.Provider value={{ shipId, ship: ship ?? null, isLoading: false }}>
      <SignalLostContext.Provider value={!!error}>
        <AudioPlayerProvider>
          {/* One per ship: each compares against how its own ship was when the screen opened */}
          <ScenarioAudio key={`audio-${shipId}`} />
          <Klaxon key={`klaxon-${shipId}`} />
          <Outlet />
        </AudioPlayerProvider>
      </SignalLostContext.Provider>
    </ShipContext.Provider>
  );
}
