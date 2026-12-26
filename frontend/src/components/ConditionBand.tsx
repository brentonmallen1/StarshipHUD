import { usePosture } from '../hooks/useShipData';
import { POSTURE_LEVELS } from '../utils/posture';
import './ConditionBand.css';

/** Names the ship's condition across the top of every player console; condition green stays quiet. */
export function ConditionBand() {
  const { data: posture } = usePosture();
  const condition = posture && posture.posture !== 'green' ? POSTURE_LEVELS[posture.posture] : null;

  // The live region stays mounted: screen readers only announce changes inside an existing one
  return (
    <div role="status">
      {condition && posture && (
        // Keyed so that moving between two conditions replays the entrance
        <div key={posture.posture} className="condition-band">
          <strong className="condition-band__label">{condition.label}</strong>
          <span className="condition-band__description">{condition.description}</span>
        </div>
      )}
    </div>
  );
}
