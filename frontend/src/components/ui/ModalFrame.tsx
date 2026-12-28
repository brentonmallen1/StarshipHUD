import type { ReactNode } from 'react';
import { useModalA11y } from '../../hooks/useModalA11y';

interface ModalFrameProps {
  /** The dialog's accessible name */
  label: string;
  /** Classes for the box, e.g. `modal-content modal-small` */
  className: string;
  onClose: () => void;
  children: ReactNode;
}

/** Backdrop and box for a dialog written inside a page. Mount it only while open. */
export function ModalFrame({ label, className, onClose, children }: ModalFrameProps) {
  const dialogRef = useModalA11y(onClose);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        className={className}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}
