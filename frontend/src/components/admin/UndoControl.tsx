import { lazy, Suspense, useState } from 'react';
import { useUndoableRuns } from '../../hooks/useShipData';
import './UndoControl.css';

const UndoScenarioModal = lazy(() =>
  import('./UndoScenarioModal').then((m) => ({ default: m.UndoScenarioModal })),
);

/** Names the last scenario that ran and offers to undo it. Shows nothing when no run is left to undo. */
export function UndoControl() {
  const { data: runs = [] } = useUndoableRuns();
  const [open, setOpen] = useState(false);
  if (runs.length === 0) {
    // The last run may be undone on another screen while this is open. Left open, the
    // dialog would come back by itself with the next scenario
    if (open) setOpen(false);
    return null;
  }

  const { scenario_name: name } = runs[0];
  return (
    <>
      <button type="button" className="undo-control" title={`Undo: ${name}`} onClick={() => setOpen(true)}>
        <span aria-hidden="true">↶</span> Undo: <span className="undo-control__name">{name}</span>
      </button>
      {open && (
        <Suspense fallback={null}>
          <UndoScenarioModal runs={runs} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
