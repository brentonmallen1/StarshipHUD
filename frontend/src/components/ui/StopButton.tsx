import './StopButton.css';

interface StopButtonProps {
  /** The accessible name, saying what stops */
  label: string;
  onClick: () => void;
  disabled?: boolean;
  /** Smaller, to sit inside a bordered control */
  inset?: boolean;
  /** Opens a choice instead of stopping at once */
  asks?: boolean;
}

/** The red stop in the header and the top strip, for whatever runs right now. */
export function StopButton({ label, onClick, disabled, inset, asks }: StopButtonProps) {
  return (
    <button
      type="button"
      className={`stop-button ${inset ? 'stop-button--inset' : ''}`}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
    >
      ■ Stop{asks && '…'}
    </button>
  );
}
