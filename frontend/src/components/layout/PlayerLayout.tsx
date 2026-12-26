import { Outlet } from 'react-router-dom';
import { usePosture } from '../../hooks/useShipData';
import { Navigator } from '../Navigator';
import { ConditionBand } from '../ConditionBand';
import { GlitchOverlay } from '../GlitchOverlay';
import { ErrorBoundary } from '../ErrorBoundary';
import { TopStrip } from './TopStrip';
import { SectorMapOverlay } from './SectorMapOverlay';
import './Layout.css';
import './SectorMapOverlay.css';

export function PlayerLayout() {
  const { data: posture } = usePosture();

  const postureClass = posture ? `posture-${posture.posture}` : '';

  return (
    <div className={`app-container player-layout ${postureClass}`}>
      <a href="#main-content" className="skip-to-content">Skip to content</a>
      <ConditionBand />
      <TopStrip />
      <main id="main-content" className="main-content">
        <ErrorBoundary level="layout">
          <Outlet />
        </ErrorBoundary>
      </main>
      <Navigator />
      <GlitchOverlay />

      {/* Sector map drawer (always rendered, tab always visible) */}
      <SectorMapOverlay />
    </div>
  );
}
