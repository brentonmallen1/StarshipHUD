import { useMutation, useQueryClient } from '@tanstack/react-query';
import { scenariosApi } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';
import { useCurrentShipId } from '../../contexts/ShipContext';
import type { RunningScenario, Scenario, ScenarioCreate, ScenarioRunRecord, ScenarioUpdate } from '../../types';

export function useCreateScenario() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: ScenarioCreate) => scenariosApi.create(data),
    onSuccess: (newScenario) => {
      queryClient.setQueriesData<Scenario[]>(
        { queryKey: ['scenarios'] },
        (oldData) => oldData ? [...oldData, newScenario] : [newScenario]
      );
      queryClient.invalidateQueries({ queryKey: ['scenarios'] });
    },
  });
}

export function useUpdateScenario() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: ScenarioUpdate }) =>
      scenariosApi.update(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['scenarios'] });
      queryClient.invalidateQueries({ queryKey: ['scenario'] });
    },
  });
}

export function useDeleteScenario() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => scenariosApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['scenarios'] });
    },
  });
}

export function useExecuteScenario() {
  const queryClient = useQueryClient();
  const { addToast } = useToast();
  return useMutation({
    mutationFn: (id: string) => scenariosApi.execute(id),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['system-states'] });
      queryClient.invalidateQueries({ queryKey: ['events'] });
      queryClient.invalidateQueries({ queryKey: ['posture'] });
      queryClient.invalidateQueries({ queryKey: ['undoable-runs'] });
      queryClient.invalidateQueries({ queryKey: ['running-scenarios'] });
      if (result.steps_to_come > 0) {
        addToast({
          type: 'success',
          message: `Scenario started: ${result.steps_to_come} timed step${result.steps_to_come !== 1 ? 's' : ''} to come`,
        });
      } else if (result.success) {
        addToast({
          type: 'success',
          message: `Scenario executed: ${result.actions_executed} action${result.actions_executed !== 1 ? 's' : ''} applied`,
        });
      } else {
        addToast({
          type: 'warning',
          message: `Scenario completed with errors: ${result.errors.join(', ')}`,
          duration: 6000,
        });
      }
    },
    onError: (error) => {
      addToast({
        type: 'error',
        message: `Scenario execution failed: ${error.message}`,
        duration: 6000,
      });
    },
  });
}

/** Cancels the steps still to come, or dismisses a run that failed. */
export function useStopScenario() {
  const queryClient = useQueryClient();
  const shipId = useCurrentShipId();
  return useMutation({
    mutationFn: (run: RunningScenario) => scenariosApi.stop(shipId!, run.id),
    // After a failure too: the usual one is that its last step just ran
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['running-scenarios'] });
      queryClient.invalidateQueries({ queryKey: ['undoable-runs'] });
    },
  });
}

export function useUndoScenarioRun() {
  const queryClient = useQueryClient();
  const { addToast } = useToast();
  return useMutation({
    mutationFn: (run: ScenarioRunRecord) => scenariosApi.undoRun(run.id),
    onSuccess: (_, run) => addToast({ type: 'success', message: `Scenario undone: ${run.scenario_name}` }),
    // Everything, because a scenario can change any part of the ship. After a failure too:
    // the usual one is that another screen already undid this run, so the list is old
    onSettled: () => {
      queryClient.invalidateQueries();
    },
  });
}

export function useRehearsalScenario() {
  // This doesn't mutate anything, just fetches preview data
  // But we use useMutation since it's triggered by user action
  return useMutation({
    mutationFn: (id: string) => scenariosApi.rehearse(id),
  });
}

export function useReorderScenarios() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ shipId, scenarioIds }: { shipId: string; scenarioIds: string[] }) =>
      scenariosApi.reorder(shipId, scenarioIds),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['scenarios'] });
    },
  });
}

export function useDuplicateScenario() {
  const queryClient = useQueryClient();
  const { addToast } = useToast();
  return useMutation({
    mutationFn: (id: string) => scenariosApi.duplicate(id),
    onSuccess: (newScenario) => {
      queryClient.setQueriesData<Scenario[]>(
        { queryKey: ['scenarios'] },
        (oldData) => oldData ? [...oldData, newScenario] : [newScenario]
      );
      queryClient.invalidateQueries({ queryKey: ['scenarios'] });
      addToast({
        type: 'success',
        message: `Scenario duplicated: ${newScenario.name}`,
      });
    },
    onError: (error) => {
      addToast({
        type: 'error',
        message: `Failed to duplicate: ${error.message}`,
      });
    },
  });
}
