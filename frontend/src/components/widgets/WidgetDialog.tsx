import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useModalA11y } from '../../hooks/useModalA11y';
import './WidgetDialog.css';

interface WidgetDialogProps {
  title: string;
  /** Shown in the header, between the title and Close */
  header?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}

/** The expanded view of a compact widget. Opens below the top strip, so alerts and timers stay readable. */
export function WidgetDialog({ title, header, onClose, children }: WidgetDialogProps) {
  const dialogRef = useModalA11y(onClose);
  // Inside the player layout, so the dialog takes the ship condition's colours
  const host = document.querySelector('.player-layout') ?? document.body;

  return createPortal(
    <div className="widget-dialog-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={dialogRef} className="widget-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <header className="widget-dialog__header">
          <h2 className="widget-dialog__title">{title}</h2>
          {header}
          <button type="button" className="widget-dialog__close" onClick={onClose}>
            ✕ Close
          </button>
        </header>
        <div className="widget-dialog__body">{children}</div>
      </div>
    </div>,
    host
  );
}
