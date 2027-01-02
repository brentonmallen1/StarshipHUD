import type { ReactNode } from 'react';
import {
  DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type Announcements,
  type CollisionDetection, type UniqueIdentifier,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { TurnEntry } from '../../types';
import './TurnSortable.css';

// Rows on the other pages of a PagedList have no size, and would all count as the top left corner
const closestShown: CollisionDetection = (args) =>
  closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((row) => row.rect.current?.height) });

interface TurnSortableProps {
  entries: TurnEntry[];
  onMove: (from: number, to: number) => void;
  children: ReactNode;
}

/** Lets the GM drag the rows inside, each with useTurnRow */
export function TurnSortable({ entries, onMove, children }: TurnSortableProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const nameOf = (id: UniqueIdentifier) => entries.find((entry) => entry.id === id)?.name;
  const place = (over: { id: UniqueIdentifier } | null) => (over ? `place ${indexOf(over.id) + 1}` : 'no place');
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${nameOf(active.id)}.`,
    onDragOver: ({ active, over }) => `${nameOf(active.id)} is at ${place(over)}.`,
    onDragEnd: ({ active, over }) => `${nameOf(active.id)} was dropped at ${place(over)}.`,
    onDragCancel: ({ active }) => `${nameOf(active.id)} was not moved.`,
  };
  const indexOf = (id: unknown) => entries.findIndex((entry) => entry.id === id);
  return (
    <DndContext
      sensors={sensors}
      accessibility={{ announcements }}
      collisionDetection={closestShown}
      onDragEnd={({ active, over }) => {
        if (over && active.id !== over.id) onMove(indexOf(active.id), indexOf(over.id));
      }}
    >
      <SortableContext items={entries.map((entry) => entry.id)} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  );
}

/** What a row needs to be dragged: props for the row, and its handle */
export function useTurnRow(entry: TurnEntry) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: entry.id });
  return {
    row: {
      ref: setNodeRef,
      style: { transform: CSS.Translate.toString(transform), transition, opacity: isDragging ? 0.5 : undefined },
    },
    handle: (
      <button
        type="button"
        className="turn-handle"
        {...attributes}
        {...listeners}
        aria-label={`Move ${entry.name}`}
        title="Drag to reorder"
      >
        <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden="true">
          {[0, 5, 10].map((y) => [0, 6].map((x) => <rect key={`${x}-${y}`} x={x} y={y} width="3" height="3" />))}
        </svg>
      </button>
    ),
  };
}
