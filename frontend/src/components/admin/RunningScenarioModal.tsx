import { ModalFrame } from '../ui/ModalFrame';
import { useStopScenario } from '../../hooks/useMutations';
import { useNow } from '../../hooks/useNow';
import { formatClock, timeToNextStep } from '../../utils/scenarioSteps';
import type { RunningScenario } from '../../types';
import '../../pages/admin/Admin.css';
import './ScenarioForm.css';
import './RunningScenarioModal.css';

function StepState({ run, index }: { run: RunningScenario; index: number }) {
  if (index < run.steps_done) return <span className="running-step--done">✓ Done</span>;
  if (run.error) {
    return index === run.steps_done ? <span className="running-step--failed">▲ Failed</span> : <span>– Skipped</span>;
  }
  return index === run.steps_done ? <span className="running-step--next">◷ Next</span> : <span>· Later</span>;
}

interface RunningScenarioModalProps {
  runs: RunningScenario[];
  selectedId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}

/** What a timed scenario did so far and what is still to come. */
export function RunningScenarioModal({ runs, selectedId, onSelect, onClose }: RunningScenarioModalProps) {
  const now = useNow(true);
  const stop = useStopScenario();
  const run = runs.find((r) => r.id === selectedId);
  if (!run) return null;

  const others = runs.filter((r) => r.id !== run.id);
  const title = `${run.error ? 'Failed' : 'Running'}: ${run.scenario_name}`;
  const next = timeToNextStep(run, now);
  return (
    <ModalFrame label={title} className="modal-content rehearsal-modal" onClose={onClose}>
      <div className="modal-header">
        <h2>{title}</h2>
        <button type="button" className="modal-close" onClick={onClose} aria-label="Close">&times;</button>
      </div>
      <div className="modal-body">
        <div className="rehearsal-content">
          <dl className="scenario-facts">
            <div><dt>Started</dt><dd>{formatClock(Math.max(0, now - new Date(run.started_at).getTime()) / 1000)} ago</dd></div>
            <div><dt>Steps done</dt><dd>{run.steps_done} of {run.steps.length}</dd></div>
            {next && <div><dt>Next in</dt><dd className="running-step--next">{next}</dd></div>}
          </dl>
          {run.error && <div className="error-item">{run.error}</div>}
          <table className="changes-table">
            <thead><tr><th>At</th><th>What happens</th><th>State</th></tr></thead>
            <tbody>
              {run.steps.map((step, index) => (
                <tr key={step.at} className={next && index === run.steps_done ? 'running-step__row--next' : undefined}>
                  <td>{formatClock(step.at)}</td>
                  <td>{step.lines.map((line, i) => <div key={i}>{line}</div>)}</td>
                  <td><StepState run={run} index={index} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {others.length > 0 && (
            <div className="rehearsal-section">
              <h4>Other scenarios</h4>
              <div className="running-step__others">
                {others.map((other) => (
                  <button key={other.id} type="button" className="btn btn-small" onClick={() => onSelect(other.id)}>
                    {other.error ? '▲ Failed: ' : ''}{other.scenario_name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="modal-footer">
        <button
          type="button"
          className={`btn running-step__stop ${run.error ? '' : 'btn-danger'}`}
          onClick={() => stop.mutate(run)}
          disabled={stop.isPending}
        >
          {run.error ? 'Dismiss' : '■ Stop'}
        </button>
        <button type="button" className="btn" onClick={onClose}>Close</button>
      </div>
    </ModalFrame>
  );
}
