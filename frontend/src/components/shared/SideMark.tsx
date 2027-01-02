import type { ThreatLevel } from '../../types';
import { SIDE_LABELS } from '../../utils/turnOrder';
import './SideMark.css';

// The shapes of the radar's contacts
const SHAPES: Record<ThreatLevel, React.ReactNode> = {
  friendly: <circle cx="6" cy="6" r="5" />,
  neutral: <rect x="1.5" y="1.5" width="9" height="9" />,
  suspicious: <polygon points="6,1 11.5,11 0.5,11" />,
  hostile: <polygon points="6,0 12,6 6,12 0,6" />,
  unknown: <polygon points="0.5,1 11.5,1 6,11" />,
};

/** Whose side someone is on, as a colour and a shape */
export function SideMark({ side }: { side: ThreatLevel }) {
  return (
    <svg className={`side-mark side-mark--${side}`} viewBox="0 0 12 12" role="img" aria-label={SIDE_LABELS[side]}>
      {SHAPES[side]}
    </svg>
  );
}
