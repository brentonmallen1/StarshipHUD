import './ExpandButton.css';

interface ExpandButtonProps {
  onClick: () => void;
  /** Accessible name, e.g. "Expand Plasma Lance" */
  label: string;
  /** Shown beside the icon, e.g. "+3 more" */
  text?: string;
}

/** Opens a compact widget's full view. */
export function ExpandButton({ onClick, label, text }: ExpandButtonProps) {
  return (
    <button type="button" className="expand-button" onClick={onClick} aria-label={text ? `${label}, ${text}` : label} title={label}>
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M8 1h5v5M13 1 8 6M6 13H1V8M1 13l5-5" />
      </svg>
      {text && <span>{text}</span>}
    </button>
  );
}
