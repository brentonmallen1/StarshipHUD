import { useState } from 'react';
import { ModalFrame } from '../ui/ModalFrame';
import { useToast } from '../../contexts/ToastContext';
import { useUndoScenarioRun } from '../../hooks/useMutations';
import { POSTURE_LEVELS } from '../../utils/posture';
import { getStatusMeta } from '../../utils/status';
import { formatTimeAgo } from '../../utils/time';
import type { ScenarioRunRecord, UndoChange, UndoState } from '../../types';
import '../../pages/admin/Admin.css';
import './ScenarioForm.css';
import './UndoScenarioModal.css';

const KIND_LABELS: Partial<Record<UndoChange['kind'], string>> = {
  transmission: 'Transmission',
  holomap_marker: 'Holomap marker',
  sensor_contact: 'Sensor contact',
};

/** A state as text, with the token of its colour when it has one. */
function describe(change: UndoChange, state: UndoState): { text: string; color?: string } {
  if (state.posture) {
    const { level, color } = POSTURE_LEVELS[state.posture];
    return { text: level, color: `var(--color-${color})` };
  }
  if (state.status) {
    const { label, cssVar } = getStatusMeta(state.status);
    const percent = change.max_value ? ` ${Math.round(((state.value ?? 0) / change.max_value) * 100)}%` : '';
    return { text: `${label}${percent}`, color: `var(${cssVar})` };
  }
  if (change.kind === 'hail') return { text: state.visible ? 'Active' : 'Off' };
  return { text: state.visible ? 'Shown' : 'Hidden' };
}

function StateCell({ change, state }: { change: UndoChange; state: UndoState }) {
  const { text, color } = describe(change, state);
  const className = change.kind === 'posture' ? 'undo-scenario__state undo-scenario__state--condition' : 'undo-scenario__state';
  return <td><span className={className} style={{ color }}>{text}</span></td>;
}

function ChangeRow({ change }: { change: UndoChange }) {
  const kind = KIND_LABELS[change.kind];
  return (
    <tr>
      <td>
        {kind && <span className="undo-scenario__kind">{kind}</span>}
        {change.name}
        {change.now && change.changed_since && (
          <span className="undo-scenario__since">▲ Changed since: was {describe(change, change.set_by_scenario).text}</span>
        )}
      </td>
      {change.now ? (
        <>
          <StateCell change={change} state={change.now} />
          <td className="arrow-cell" aria-hidden="true">→</td>
          <StateCell change={change} state={change.after_undo} />
        </>
      ) : (
        <td colSpan={3}><span className="undo-scenario__state">Deleted: stays deleted</span></td>
      )}
    </tr>
  );
}

const changedSince = (run: ScenarioRunRecord) => run.changes.filter((c) => c.changed_since).length;

interface UndoScenarioModalProps {
  /** Newest first; at least one */
  runs: ScenarioRunRecord[];
  onClose: () => void;
}

/** Shows what undoing a run changes, for the last run or one picked from the earlier ones. */
export function UndoScenarioModal({ runs, onClose }: UndoScenarioModalProps) {
  // By id, so a scenario that runs while this is open can't replace the one being confirmed
  const [selectedId, setSelectedId] = useState<string | null>(runs[0].id);
  const undo = useUndoScenarioRun();
  const { addToast } = useToast();
  const run = runs.find((r) => r.id === selectedId);

  if (!run) {
    return (
      <ModalFrame key="runs" label="Earlier runs" className="modal-content rehearsal-modal" onClose={onClose}>
        <div className="modal-header">
          <h2>Earlier runs</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">&times;</button>
        </div>
        <div className="modal-body">
          <table className="changes-table undo-scenario__table">
            <thead>
              <tr><th>Scenario</th><th>Ran</th><th>Changes</th><th>Changed since</th><th aria-label="Undo" /></tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id}>
                  <td>{r.scenario_name}</td>
                  <td>{formatTimeAgo(r.created_at)}</td>
                  <td>{r.changes.length}</td>
                  <td>{changedSince(r) > 0 ? <span className="undo-scenario__warn">▲ {changedSince(r)}</span> : 0}</td>
                  <td className="undo-scenario__action">
                    <button type="button" className="btn btn-small" onClick={() => setSelectedId(r.id)} aria-label={`Undo ${r.scenario_name}`}>
                      ↶ Undo
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>Close</button>
        </div>
      </ModalFrame>
    );
  }

  const title = `Undo: ${run.scenario_name}`;
  const since = changedSince(run);
  const confirm = () =>
    undo.mutate(run.id, {
      onSuccess: () => {
        addToast({ type: 'success', message: `Scenario undone: ${run.scenario_name}` });
        onClose();
      },
    });

  return (
    <ModalFrame key="undo" label={title} className="modal-content rehearsal-modal" onClose={onClose}>
      <div className="modal-header">
        <h2>{title}</h2>
        <button type="button" className="modal-close" onClick={onClose} aria-label="Close">&times;</button>
      </div>
      <div className="modal-body">
        <div className="rehearsal-content">
          <dl className="undo-scenario__facts">
            <div><dt>Ran</dt><dd>{formatTimeAgo(run.created_at)}</dd></div>
            <div><dt>Changes</dt><dd>{run.changes.length}</dd></div>
            <div><dt>Changed since</dt><dd className={since > 0 ? 'undo-scenario__warn' : undefined}>{since}</dd></div>
          </dl>
          {run.changes.length > 0 && (
            <div className="rehearsal-section">
              <h4>Goes back</h4>
              <table className="changes-table undo-scenario__table">
                <thead>
                  <tr><th>Item</th><th>Now</th><th aria-hidden="true" /><th>After undo</th></tr>
                </thead>
                <tbody>
                  {run.changes.map((change) => <ChangeRow key={`${change.kind}-${change.target_id}`} change={change} />)}
                </tbody>
              </table>
            </div>
          )}
          {run.events.length > 0 && (
            <div className="rehearsal-section">
              <h4>Removed from the ship's log</h4>
              <div className="events-list">
                {run.events.map((event, i) => (
                  <div key={i} className="event-preview">
                    <span className={`event-severity severity-${event.severity}`}>{event.severity}</span>
                    <span className="event-message">{event.message}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {run.sounds.length > 0 && (
            <div className="rehearsal-section">
              <h4>Can't be undone</h4>
              {run.sounds.map((sound, i) => (
                <div key={i} className="undo-scenario__sound">♪ {sound}: already played</div>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="modal-footer">
        {runs.length > 1 && (
          <button type="button" className="btn undo-scenario__earlier" onClick={() => setSelectedId(null)}>Earlier runs</button>
        )}
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" onClick={confirm} disabled={undo.isPending}>↶ Undo scenario</button>
      </div>
    </ModalFrame>
  );
}
