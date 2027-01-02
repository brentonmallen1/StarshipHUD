import { useIsGM } from '../../contexts/RoleContext';
import { RunningScenarioControl } from '../admin/RunningScenarioControl';
import { AlertTicker } from '../AlertTicker';
import { PlayerTimerBar } from '../PlayerTimerBar';
import { SignalLost } from '../SignalLost';
import { SoundControl } from '../SoundControl';
import { TurnTab } from './TurnTab';
import './TopStrip.css';

/**
 * The turn order, alerts, timers, a lost-signal notice and (for GMs) a running scenario and the playing sound, above every player console.
 * Its height is always reserved, so a console never moves when an alert arrives.
 * `shared` is a screen for the whole table, so it belongs to no one's character.
 */
export function TopStrip({ shared = false }: { shared?: boolean }) {
  const isGM = useIsGM();
  return (
    <div className="top-strip">
      <div className="top-strip__side">
        <TurnTab shared={shared} />
        <AlertTicker />
      </div>
      <PlayerTimerBar />
      <div className="top-strip__side top-strip__side--end">
        <SignalLost />
        {isGM && <RunningScenarioControl />}
        {isGM && <SoundControl />}
      </div>
    </div>
  );
}
