import { lazy, Suspense, useState } from 'react';
import { useRunningScenarios } from '../../hooks/useShipData';
import { useStopScenario } from '../../hooks/useMutations';
import { useNow } from '../../hooks/useNow';
import { timeToNextStep } from '../../utils/scenarioSteps';
import { StopButton } from '../ui/StopButton';
import './RunningScenarioControl.css';

const RunningScenarioModal = lazy(() =>
  import('./RunningScenarioModal').then((m) => ({ default: m.RunningScenarioModal })),
);

/**
 * Names the timed scenario whose next step is due first, and stops it. A failed one stays
 * until the GM dismisses it. GMs only: the name gives the plot away.
 */
export function RunningScenarioControl() {
  const { data: runs = [] } = useRunningScenarios();
  const stop = useStopScenario();
  const now = useNow(runs.some((run) => run.next_at));
  // By id, so the dialog stays on the scenario the GM opened when another one is due sooner
  const [openId, setOpenId] = useState<string | null>(null);
  if (openId && !runs.some((run) => run.id === openId)) setOpenId(null);
  if (runs.length === 0) return null;

  // The list has the failed ones last
  const run = runs[0];
  const failed = run.next_at === null;
  const others = runs.filter((r) => r !== run && (r.next_at === null) === failed).length;
  const hiddenFailure = failed ? undefined : runs.find((r) => r.next_at === null);
  // Which run is first changes the moment a step runs, so a click could stop the wrong one
  const choose = !failed && others > 0;
  const next = `Step ${run.steps_done + 1} of ${run.steps.length}`;
  return (
    <>
      <div className={`running-scenario ${failed ? 'running-scenario--failed' : ''}`}>
        <button type="button" className="running-scenario__open" title={run.scenario_name} onClick={() => setOpenId(run.id)}>
          <span aria-hidden="true">{failed ? '▲' : '▶'}</span>
          <span className="running-scenario__name">{run.scenario_name}</span>
          <span className="running-scenario__step">{failed ? `Failed at ${next}` : `${next} in`}</span>
          {!failed && <b>{timeToNextStep(run, now)}</b>}
          {others > 0 && <span className="running-scenario__more">+{others}</span>}
        </button>
        {failed ? (
          <button
            type="button"
            className="running-scenario__dismiss"
            onClick={() => stop.mutate(run)}
            disabled={stop.isPending}
            aria-label={`Dismiss ${run.scenario_name}`}
          >
            &times;
          </button>
        ) : (
          <StopButton
            inset
            asks={choose}
            label={choose ? 'Choose a scenario to stop' : `Stop ${run.scenario_name}`}
            onClick={() => (choose ? setOpenId(run.id) : stop.mutate(run))}
            disabled={stop.isPending}
          />
        )}
      </div>
      {hiddenFailure && (
        <button
          type="button"
          className="running-scenario running-scenario--failed running-scenario__failure"
          title={hiddenFailure.scenario_name}
          onClick={() => setOpenId(hiddenFailure.id)}
        >
          <span aria-hidden="true">▲</span> Failed
        </button>
      )}
      {openId && (
        <Suspense fallback={null}>
          <RunningScenarioModal runs={runs} selectedId={openId} onSelect={setOpenId} onClose={() => setOpenId(null)} />
        </Suspense>
      )}
    </>
  );
}
