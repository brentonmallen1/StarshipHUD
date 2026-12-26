import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '../contexts/ToastContext';
import { isApiError } from '../services/api';

/**
 * Shows a toast for any failed mutation, so no button can fail silently.
 *
 * Mutations with their own `onError` report themselves. One whose component shows
 * the error in place opts out with `meta: { errorShownInline: true }`.
 */
export function MutationErrorToasts() {
  const queryClient = useQueryClient();
  const { addToast } = useToast();

  useEffect(
    () =>
      queryClient.getMutationCache().subscribe((event) => {
        if (event.type !== 'updated' || event.action.type !== 'error') return;
        const { options } = event.mutation;
        const error: unknown = event.action.error;
        // A 401 ends the session, which already takes the user to the login screen
        if (options.onError || options.meta?.errorShownInline || isApiError(error, 401)) return;
        const reason = isApiError(error) ? error.message : 'the ship\'s server did not respond';
        addToast({ type: 'error', message: `Action failed: ${reason}`, duration: 6000 });
      }),
    [queryClient, addToast]
  );

  return null;
}
