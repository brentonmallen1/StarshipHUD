import type { WidgetInstance, SystemState } from '../../types';
import { getWidgetType, isUnlinked } from './widgetRegistry';
import { FallbackWidget } from './FallbackWidget';
import { ErrorBoundary } from '../ErrorBoundary';
import './widgets.css';

interface Props {
  instance: WidgetInstance;
  systemStates: Map<string, SystemState>;
  isEditing: boolean;
  isSelected: boolean;
  canEditData: boolean;
  onConfigChange?: (patch: Record<string, unknown>) => void;
}

// React 18 has no type for `inert`. The editor shows the real widget, and it must
// not fire a weapon when the GM clicks or drags it.
const INERT = { inert: '' } as object;

export function WidgetRenderer({ instance, systemStates, isEditing, isSelected, canEditData, onConfigChange }: Props) {
  const widgetType = getWidgetType(instance.widget_type);
  const WidgetComponent = widgetType?.Renderer ?? FallbackWidget;

  const hideBorder = instance.config?.hide_border === true;

  const isCompact = widgetType?.isCompact?.(instance) ?? false;

  const widget = (
    <WidgetComponent
      instance={instance}
      systemStates={systemStates}
      isSelected={isSelected}
      canEditData={canEditData}
      isCompact={isCompact}
      onConfigChange={onConfigChange}
    />
  );

  return (
    <div className={`widget ${isSelected ? 'selected' : ''}${hideBorder ? ' widget--no-border' : ''}`} data-widget-type={instance.widget_type}>
      <ErrorBoundary level="widget" widgetType={widgetType?.name ?? instance.widget_type}>
        {isEditing ? <div className="widget-preview" {...INERT}>{widget}</div> : widget}
      </ErrorBoundary>
      {instance.label && (
        <div className="widget-custom-label">{instance.label}</div>
      )}
      {isEditing && widgetType && (
        <div className={`widget-type-label${isUnlinked(instance) ? ' widget-type-label--unlinked' : ''}`}>
          {widgetType.name}{isCompact && ' · compact'}{isUnlinked(instance) && ' · ⚠ not linked'}
        </div>
      )}
    </div>
  );
}
