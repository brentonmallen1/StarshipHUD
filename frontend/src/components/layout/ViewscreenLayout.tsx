import { useEffect } from 'react';
import { Outlet, useNavigate, useParams } from 'react-router-dom';
import { usePosture } from '../../hooks/useShipData';
import { viewscreenChannel, type ViewscreenMessage } from '../../utils/viewscreen';
import { ConditionBand } from '../ConditionBand';
import { ErrorBoundary } from '../ErrorBoundary';
import { GlitchOverlay } from '../GlitchOverlay';
import { TopStrip } from './TopStrip';
import './Layout.css';

/**
 * A console alone in its window, for a TV that the whole table sees. It has no menu, because
 * the GM's pages choose what it shows. RoleContext and the API client make it a player's
 * screen, although a GM's browser opened it.
 */
export function ViewscreenLayout() {
  const { shipId, panelSlug } = useParams<{ shipId: string; panelSlug: string }>();
  const navigate = useNavigate();
  const { data: posture } = usePosture();

  useEffect(() => {
    const channel = viewscreenChannel(shipId!);
    const say = (showing: string | null) => channel.postMessage({ showing } satisfies ViewscreenMessage);
    channel.onmessage = ({ data }: MessageEvent<ViewscreenMessage>) => {
      if ('show' in data) {
        // Also when it shows that console already: the GM's page waits for an answer
        say(data.show);
        navigate(`/${shipId}/viewscreen/${data.show}`, { replace: true });
      }
      if ('ask' in data) say(panelSlug!);
    };
    const closing = () => say(null);
    window.addEventListener('pagehide', closing);
    say(panelSlug!);
    return () => {
      window.removeEventListener('pagehide', closing);
      channel.close();
    };
  }, [shipId, panelSlug, navigate]);

  return (
    <div className={`app-container player-layout ${posture ? `posture-${posture.posture}` : ''}`}>
      <ConditionBand />
      <TopStrip shared />
      <main id="main-content" className="main-content">
        <ErrorBoundary level="layout">
          <Outlet />
        </ErrorBoundary>
      </main>
      <GlitchOverlay />
    </div>
  );
}
