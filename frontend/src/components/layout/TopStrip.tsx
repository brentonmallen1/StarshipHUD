import { useIsGM } from '../../contexts/RoleContext';
import { AlertTicker } from '../AlertTicker';
import { PlayerTimerBar } from '../PlayerTimerBar';
import { SoundControl } from '../SoundControl';
import './TopStrip.css';

/**
 * Alerts, timers and (for GMs) the playing sound, above every player console.
 * Its height is always reserved, so a console never moves when an alert arrives.
 */
export function TopStrip() {
  const isGM = useIsGM();
  return (
    <div className="top-strip">
      <div className="top-strip__side">
        <AlertTicker />
      </div>
      <PlayerTimerBar />
      <div className="top-strip__side top-strip__side--end">{isGM && <SoundControl />}</div>
    </div>
  );
}
