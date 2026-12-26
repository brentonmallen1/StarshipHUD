import { Suspense } from 'react';
import type { SystemState, WidgetBindings, WidgetInstance } from '../../types';
import { getWidgetType } from './widgetRegistry';
import { SystemSelect } from './config/fields';

interface Props {
  /** The widget with its unsaved config and bindings */
  draft: WidgetInstance;
  systemStates: SystemState[];
  onConfigChange: (patch: Record<string, unknown>) => void;
  onBindingsChange: (patch: Partial<WidgetBindings>) => void;
}

/** What a GM can set on a widget: its system and the type's own settings. Shared by adding and configuring. */
export function WidgetSettings({ draft, systemStates, onConfigChange, onBindingsChange }: Props) {
  const type = getWidgetType(draft.widget_type);
  const ConfigEditor = type?.ConfigEditor;
  const picksSystem = type?.binding === 'system' || type?.binding === 'optional-system';
  return (
    <>
      {picksSystem && (
        <div className="configure-section">
          <label className="configure-label">System{type.binding === 'optional-system' ? ' (Optional)' : ''}</label>
          <SystemSelect
            value={draft.bindings.system_state_id}
            systemStates={systemStates}
            onChange={(system_state_id) => onBindingsChange({ system_state_id: system_state_id || undefined })}
          />
        </div>
      )}
      {ConfigEditor && (
        <Suspense fallback={<p className="field-hint">Loading settings…</p>}>
          <ConfigEditor
            widget={draft}
            config={draft.config}
            onChange={onConfigChange}
            bindings={draft.bindings}
            onBindingsChange={onBindingsChange}
            systemStates={systemStates}
          />
        </Suspense>
      )}
    </>
  );
}
