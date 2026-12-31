import { useMutation, useQueryClient } from '@tanstack/react-query';
import { gameSessionsApi, recapApi } from '../../services/api';
import type { GameSession, Patch, RecapSettingsUpdate } from '../../types';

/** The answer goes into the list at once, so an editor never falls back to the old text for a moment */
function useSessionMutation<T>(mutationFn: (args: T) => Promise<GameSession>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (session) => {
      const queryKey = ['game-sessions', session.ship_id];
      queryClient.setQueryData<GameSession[]>(queryKey, (old) =>
        old?.map((other) => (other.id === session.id ? session : other)),
      );
      return queryClient.invalidateQueries({ queryKey });
    },
  });
}

export const useStartSession = () =>
  useSessionMutation(({ shipId, title }: { shipId: string; title: string | null }) =>
    gameSessionsApi.start(shipId, title),
  );

export const useEndSession = () => useSessionMutation(gameSessionsApi.end);

export const useUpdateSession = () =>
  useSessionMutation(({ id, data }: { id: string; data: Patch<Pick<GameSession, 'title' | 'recap'>> }) =>
    gameSessionsApi.update(id, data),
  );

export const useShareRecap = () => useSessionMutation(gameSessionsApi.share);

export const useUnshareRecap = () => useSessionMutation(gameSessionsApi.unshare);

export function useDeleteSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: gameSessionsApi.delete,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['game-sessions'] }),
  });
}

/** Refreshes the record also after a failure, because failed requests are in it too */
function useRecordedRequest<T, R>(mutationFn: (args: T) => Promise<R>, errorShownInline: boolean) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    meta: { errorShownInline },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['recap-requests'] }),
  });
}

export const useDraftRecap = () => useRecordedRequest(gameSessionsApi.draft, false);

export const useTestRecapModel = () => useRecordedRequest(() => recapApi.test(), true);

export function useListRecapModels() {
  return useMutation({ mutationFn: () => recapApi.listModels(), meta: { errorShownInline: true } });
}

export function useUpdateRecapSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: RecapSettingsUpdate) => recapApi.updateSettings(data),
    onSuccess: (settings) => queryClient.setQueryData(['recap-settings'], settings),
  });
}
