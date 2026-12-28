import { useContext } from 'react';
import { SignalLostContext } from '../contexts/SignalLostContext';
import './SignalLost.css';

/** Says that the screen stopped updating. The live region stays mounted so screen readers announce it. */
export function SignalLost() {
  const lost = useContext(SignalLostContext);
  return (
    <div className="signal-lost-region" role="status">
      {lost && (
        <span className="signal-lost" title="The screen is not updating. Reconnecting automatically.">
          <span aria-hidden="true">&#x26A0;</span> SIGNAL LOST
          <span className="signal-lost__detail"> &mdash; RECONNECTING</span>
        </span>
      )}
    </div>
  );
}
