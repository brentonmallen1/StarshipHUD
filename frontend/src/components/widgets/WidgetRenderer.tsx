import type { WidgetInstance, SystemState } from '../../types';
import { getWidgetType } from './widgetRegistry';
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

// React 18 has no type for `inert`. The editor's live preview must not fire a
// weapon when the GM clicks or drags it.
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
      isEditing={isEditing}
      isSelected={isSelected}
      canEditData={canEditData}
      isCompact={isCompact}
      onConfigChange={onConfigChange}
    />
  );

  return (
    <div className={`widget ${isSelected ? 'selected' : ''}${hideBorder ? ' widget--no-border' : ''}`} data-widget-type={instance.widget_type}>
      <ErrorBoundary level="widget" widgetType={widgetType?.name ?? instance.widget_type}>
        {isCompact && isEditing ? <div className="widget-preview" {...INERT}>{widget}</div> : widget}
      </ErrorBoundary>
      {instance.label && (
        <div className="widget-custom-label">{instance.label}</div>
      )}
      {isEditing && widgetType && (
        <div className="widget-type-label">{widgetType.name}{isCompact && ' · compact'}</div>
      )}
    </div>
  );
}
