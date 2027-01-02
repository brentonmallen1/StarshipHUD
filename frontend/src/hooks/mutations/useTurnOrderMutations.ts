import { useMutation, useQueryClient } from '@tanstack/react-query';
import { arrayMove } from '@dnd-kit/sortable';
import { turnOrderApi } from '../../services/api';
import { useShipContext } from '../../contexts/ShipContext';
import type { TurnEntry, TurnEntryCreate, TurnOrder } from '../../types';

/** What a GM does with the turn order, for the page and the widget. `order` is what the screen shows. */
export function useTurnControls(order: TurnOrder | undefined) {
  const queryClient = useQueryClient();
  const shipId = useShipContext().shipId!;
  const gmKey = ['turn-order', shipId, false];
  const { mutateAsync, mutate, isPending } = useMutation({
    mutationFn: (change: () => Promise<TurnOrder>) => change(),
    onSuccess: (changed) => queryClient.setQueryData(gmKey, changed),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['turn-order'] });
      queryClient.invalidateQueries({ queryKey: ['events'] });
    },
  });

  return {
    isPending,
    setActive: (active: boolean) => mutate(() => turnOrderApi.setActive(shipId, active)),
    step: (to: 'next' | 'previous') => order?.current_id && mutate(() => turnOrderApi.step(shipId, to, order)),
    restart: () => mutate(() => turnOrderApi.restart(shipId)),
    removeAll: () => mutateAsync(() => turnOrderApi.removeAll(shipId)),
    add: (entries: TurnEntryCreate[]) => mutateAsync(() => turnOrderApi.add(shipId, entries)),
    setHidden: (entry: TurnEntry, hidden: boolean) =>
      mutate(() => turnOrderApi.setHidden(shipId, entry.id, hidden)),
    remove: (entry: TurnEntry) => mutateAsync(() => turnOrderApi.remove(shipId, entry.id)),
    move: (from: number, to: number) => {
      if (!order) return;
      const entries = arrayMove(order.entries, from, to);
      // Shown at once, or a dropped row would jump back until the server answers
      queryClient.setQueryData(gmKey, { ...order, entries });
      mutate(() => turnOrderApi.reorder(shipId, entries.map((entry) => entry.id)));
    },
  };
}
