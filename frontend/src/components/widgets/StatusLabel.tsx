import type { ReactNode } from 'react';
import type { SystemStatus } from '../../types';
import { getStatusLabel, getStatusShape, statusCssColor } from '../../utils/status';

/**
 * Status as shape + word. Coloured inline because the global .status-* classes
 * also set opacity and animation, which would stack with the widget root's own.
 */
export function StatusLabel({ status, children }: { status: SystemStatus; children?: ReactNode }) {
  return (
    <span className="status-readout" style={{ color: statusCssColor(status) }}>
      <span className={`status-icon status-readout__icon status-icon-${getStatusShape(status)}`} aria-hidden="true" />
      <span className="status-readout__text">{children ?? getStatusLabel(status)}</span>
    </span>
  );
}
