import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  arrayMove,
} from '@dnd-kit/sortable';
import type { ScenarioAction, SystemState, ShipEvent, HolomapMarker, SensorContact } from '../../types';
import type { SoundboardWidgetConfig } from '../../types';
import { countActions, isWait, waitEndsAt } from '../../utils/scenarioSteps';
import { ActionRow } from './ActionRow';
import { WaitRow } from './WaitRow';
import './ScenarioForm.css';

interface SoundboardWidgetInfo {
  id: string;
  panelName: string;
  config: SoundboardWidgetConfig;
}

interface ActionBuilderProps {
  actions: ScenarioAction[];
  systems: SystemState[];
  transmissions?: ShipEvent[];
  holomapMarkers?: HolomapMarker[];
  sensorContacts?: SensorContact[];
  audioAssets?: string[];
  soundboardWidgets?: SoundboardWidgetInfo[];
  onChange: (actions: ScenarioAction[]) => void;
}

export function ActionBuilder({ actions, systems, transmissions, holomapMarkers, sensorContacts, audioAssets, soundboardWidgets, onChange }: ActionBuilderProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleActionChange = (index: number, action: ScenarioAction) => {
    const newActions = [...actions];
    newActions[index] = action;
    onChange(newActions);
  };

  const handleRemoveAction = (index: number) => {
    const newActions = actions.filter((_, i) => i !== index);
    onChange(newActions);
  };

  const handleAddAction = () => {
    const defaultAction: ScenarioAction = {
      type: 'set_status',
      target: systems[0]?.id ?? '',
      value: 'degraded',
    };
    onChange([...actions, defaultAction]);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    if (over && active.id !== over.id) {
      const oldIndex = parseInt(String(active.id).replace('action-', ''), 10);
      const newIndex = parseInt(String(over.id).replace('action-', ''), 10);
      onChange(arrayMove(actions, oldIndex, newIndex));
    }
  };

  const actionIds = actions.map((_, index) => `action-${index}`);

  return (
    <div className="action-builder">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={actionIds} strategy={verticalListSortingStrategy}>
          <div className="action-list">
            {actions.length === 0 ? (
              <p className="no-actions">No actions defined. Add an action to get started.</p>
            ) : (
              actions.map((action, index) => isWait(action) ? (
                <WaitRow
                  key={`action-${index}`}
                  id={`action-${index}`}
                  action={action}
                  index={index}
                  endsAt={waitEndsAt(actions, index)}
                  onChange={handleActionChange}
                  onRemove={handleRemoveAction}
                />
              ) : (
                <ActionRow
                  key={`action-${index}`}
                  id={`action-${index}`}
                  action={action}
                  index={index}
                  number={countActions(actions.slice(0, index + 1))}
                  systems={systems}
                  transmissions={transmissions}
                  holomapMarkers={holomapMarkers}
                  sensorContacts={sensorContacts}
                  audioAssets={audioAssets}
                  soundboardWidgets={soundboardWidgets}
                  onChange={handleActionChange}
                  onRemove={handleRemoveAction}
                />
              ))
            )}
          </div>
        </SortableContext>
      </DndContext>

      <div className="action-builder__add">
        <button type="button" className="btn add-action-btn" onClick={handleAddAction}>
          + Add Action
        </button>
        <button
          type="button"
          className="btn add-action-btn"
          onClick={() => onChange([...actions, { type: 'wait', value: 5 }])}
        >
          + Add Wait
        </button>
      </div>
    </div>
  );
}
