import { useState } from 'react';
import { useIsGM } from '../../contexts/RoleContext';
import { RunningScenarioControl } from '../admin/RunningScenarioControl';
import { AlertTicker } from '../AlertTicker';
import { PlayerTimerBar } from '../PlayerTimerBar';
import { SignalLost } from '../SignalLost';
import { SoundControl } from '../SoundControl';
import { TurnTab, type TurnDrawer } from './TurnTab';
import './TopStrip.css';

/**
 * The turn order, alerts, timers, a lost-signal notice and (for GMs) a running scenario and the playing sound, above every player console.
 * Its height is always reserved, so a console never moves when an alert arrives.
 * `shared` is a screen for the whole table, so it belongs to no one's character.
 */
export function TopStrip({ shared = false }: { shared?: boolean }) {
  const isGM = useIsGM();
  // Both open in the same place over the console, so one closes the other
  const [drawer, setDrawer] = useState<'alerts' | TurnDrawer>(null);
  return (
    <div className="top-strip">
      <div className="top-strip__side">
        <TurnTab shared={shared} open={drawer === 'alerts' ? null : drawer} setOpen={setDrawer} />
        <AlertTicker isExpanded={drawer === 'alerts'} onToggle={() => setDrawer(drawer === 'alerts' ? null : 'alerts')} />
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
