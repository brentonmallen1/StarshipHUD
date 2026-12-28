import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { ScenarioAction } from '../../types';
import { formatClock } from '../../utils/scenarioSteps';

interface WaitRowProps {
  id: string;
  action: ScenarioAction;
  index: number;
  /** Seconds from the start of the scenario to the end of this wait */
  endsAt: number;
  onChange: (index: number, action: ScenarioAction) => void;
  onRemove: (index: number) => void;
}

/** A pause between two steps of a scenario. */
export function WaitRow({ id, action, index, endsAt, onChange, onRemove }: WaitRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const inputId = `${id}-seconds`;
  return (
    <div
      className="wait-row"
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }}
    >
      <button type="button" className="action-drag-handle" {...attributes} {...listeners} title="Drag to reorder">
        ⋮⋮
      </button>
      <span aria-hidden="true">◷</span>
      <label htmlFor={inputId}>Wait</label>
      <input
        id={inputId}
        type="number"
        min={1}
        max={3600}
        step={1}
        required
        value={(action.value as number | undefined) ?? ''}
        onChange={(e) => onChange(index, { ...action, value: e.target.value === '' ? undefined : Number(e.target.value) })}
      />
      <span>seconds</span>
      <span className="wait-row__at">next steps at {formatClock(endsAt)}</span>
      <button type="button" className="btn btn-danger action-remove" onClick={() => onRemove(index)} aria-label="Remove wait">
        &times;
      </button>
    </div>
  );
}
