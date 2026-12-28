import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { useIsGM } from '../../contexts/RoleContext';
import { useShipContext } from '../../contexts/ShipContext';
import { usePosture } from '../../hooks/useShipData';
import { useReportScreen } from '../../hooks/useReportScreen';
import { shouldBoot } from '../../utils/bootSequence';
import { getPlayerName, savePlayerName } from '../../utils/join';
import { BootSequence, type BootPhase } from '../BootSequence';
import { Navigator } from '../Navigator';
import { ConditionBand } from '../ConditionBand';
import { GlitchOverlay } from '../GlitchOverlay';
import { ErrorBoundary } from '../ErrorBoundary';
import { TopStrip } from './TopStrip';
import { SectorMapOverlay } from './SectorMapOverlay';
import './Layout.css';
import './SectorMapOverlay.css';

/** What the pages inside get with useOutletContext */
export interface PlayerOutletContext {
  playerName: string;
  setPlayerName: (name: string) => void;
}

export function PlayerLayout() {
  const { data: posture } = usePosture();
  const { shipId } = useShipContext();
  const isGM = useIsGM();
  const [boot, setBoot] = useState<BootPhase>(() => (shipId && !isGM && shouldBoot(shipId) ? 'waiting' : 'done'));

  const [playerName, setName] = useState(getPlayerName);
  const setPlayerName = (name: string) => {
    savePlayerName(name);
    setName(name);
  };
  useReportScreen(shipId, playerName);

  const postureClass = posture ? `posture-${posture.posture}` : '';

  return (
    <>
      {boot !== 'done' && <BootSequence phase={boot} setPhase={setBoot} />}
      <div className={`app-container player-layout ${postureClass} ${boot === 'playing' ? 'boot-console' : ''}`}>
        <a href="#main-content" className="skip-to-content">Skip to content</a>
        <ConditionBand />
        <TopStrip />
        <main id="main-content" className="main-content">
          <ErrorBoundary level="layout">
            <Outlet context={{ playerName, setPlayerName } satisfies PlayerOutletContext} />
          </ErrorBoundary>
        </main>
        <Navigator />
        <GlitchOverlay />

        {/* Sector map drawer (always rendered, tab always visible) */}
        <SectorMapOverlay />
      </div>
    </>
  );
}
