import { useUpdateSystemState } from '../../hooks/useMutations';
import type { WidgetRendererProps } from '../../types';
import { getConfig } from '../../types';
import type { HealthBarConfig } from '../../types';
import { useBoundSystem } from '../../hooks/useBoundSystem';
import { getStatusShape, statusCssColor } from '../../utils/status';
import { HEALTH_BAR_DEFAULTS } from '../../types';
import { StatusLabel } from './StatusLabel';

/**
 * Format value display based on whether system uses discrete thresholds
 * Discrete systems show "4/6", percentage-based show "67%"
 */
function formatValueDisplay(value: number, maxValue: number, unit: string, hasCustomThresholds: boolean): string {
  if (hasCustomThresholds) {
    // Discrete mode: show value/max
    return `${Math.round(value)}/${Math.round(maxValue)}`;
  }
  // Percentage mode: show value + unit
  return `${value}${unit}`;
}

/**
 * LimitingParentLabel - Shows the name of the parent system limiting this one
 */
function LimitingParentLabel({ limitingParent }: { limitingParent: { id: string; name: string; effective_status: string } }) {
  return (
    <span className={`limiting-parent-label status-${limitingParent.effective_status}`}>
      ← {limitingParent.name}
    </span>
  );
}

/**
 * SegmentedBar - Renders discrete segments for the health bar
 */
function SegmentedBar({
  percentage,
  segmentCount,
  status,
  isVertical,
}: {
  percentage: number;
  segmentCount: number;
  status: string;
  isVertical: boolean;
}) {
  const filledSegments = Math.round((percentage / 100) * segmentCount);
  const segments = [];

  for (let i = 0; i < segmentCount; i++) {
    const isFilled = isVertical ? i < filledSegments : i < filledSegments;
    segments.push(
      <div
        key={i}
        className={`health-bar-segment${isFilled ? ` filled ${status}` : ' empty'}`}
      />
    );
  }

  // For vertical, reverse order so filled segments appear at bottom
  if (isVertical) {
    segments.reverse();
  }

  return (
    <div className={`health-bar-segments${isVertical ? ' vertical' : ''}`}>
      {segments}
    </div>
  );
}

export function HealthBarWidget({ instance, systemStates, isEditing, canEditData, isCompact }: WidgetRendererProps) {
  const config = getConfig<HealthBarConfig>(instance.config);
  const { systemId, system, status } = useBoundSystem(instance, systemStates);

  // Mutation hook
  const updateSystemState = useUpdateSystemState();

  // Check if we can edit this system (must be bound to a real system, not static config)
  const canEdit = canEditData && !!systemId && !!system;

  // Config options
  const orientation = config.orientation ?? HEALTH_BAR_DEFAULTS.orientation;
  const isVertical = orientation === 'vertical';
  const segmented = config.segmented ?? HEALTH_BAR_DEFAULTS.segmented;
  const segmentCount = Math.min(20, Math.max(4, config.segment_count ?? HEALTH_BAR_DEFAULTS.segment_count));

  const title = config.title ?? system?.name ?? 'Unknown';
  const value = system?.value ?? 0;
  const maxValue = system?.max_value ?? 100;
  const unit = system?.unit ?? '%';
  const limitingParent = system?.limiting_parent;
  const hasCustomThresholds = !!system?.status_thresholds;

  const percentage = maxValue > 0 ? (value / maxValue) * 100 : 0;
  const valueDisplay = formatValueDisplay(value, maxValue, unit, hasCustomThresholds);

  // Inline edit handlers
  const step = hasCustomThresholds ? 1 : 5;

  const handleIncrement = () => {
    if (canEdit && systemId) {
      const newValue = Math.min(value + step, maxValue);
      updateSystemState.mutate({ id: systemId, data: { value: newValue } });
    }
  };

  const handleDecrement = () => {
    if (canEdit && systemId) {
      const newValue = Math.max(value - step, 0);
      updateSystemState.mutate({ id: systemId, data: { value: newValue } });
    }
  };

  // A linked compact widget previews itself; an unlinked one must say so, not show made-up values
  if (isEditing && !(isCompact && systemId)) {
    return (
      <div className={`health-bar-widget${isVertical ? ' vertical' : ''} editing status-${status}`}>
        <span className="hud-title health-bar-title">{title}</span>
        {systemId ? (
          <div className="editing-hint">Bound to: {systemId}</div>
        ) : (
          <div className="editing-hint">Static config (no binding)</div>
        )}
      </div>
    );
  }

  const editControls = canEdit && (
    <div className="inline-edit-controls">
      <button
        className="hud-action inline-edit-btn"
        onClick={handleDecrement}
        disabled={value <= 0}
        title="Decrease"
        type="button"
      >
        −
      </button>
      <button
        className="hud-action inline-edit-btn"
        onClick={handleIncrement}
        disabled={value >= maxValue}
        title="Increase"
        type="button"
      >
        +
      </button>
    </div>
  );

  // Vertical variant - compact bar with icon indicator and title
  if (isVertical) {
    return (
      <div className={`health-bar-widget vertical status-${status}`}>
        {editControls}

        <span className={`health-bar-value-vertical status-${status}`}>
          {valueDisplay}
        </span>

        {segmented ? (
          <SegmentedBar
            percentage={percentage}
            segmentCount={segmentCount}
            status={status}
            isVertical={true}
          />
        ) : (
          <div className="health-bar-container-vertical">
            <div
              className={`health-bar-fill-vertical ${status}`}
              style={{ height: `${percentage}%` }}
            />
          </div>
        )}

        <div
          className={`status-icon status-icon--md status-icon-${getStatusShape(status)} status-${status}`}
        />
        {limitingParent && <LimitingParentLabel limitingParent={limitingParent} />}

        <span className="hud-title health-bar-title-vertical">{title}</span>
      </div>
    );
  }

  if (isCompact) {
    return (
      <div className={`gauge-compact status-${status}`}>
        <div className="gauge-compact__identity">
          <span className="gauge-compact__name">{title}</span>
          <span className="gauge-compact__status">
            <StatusLabel status={status} />
            {limitingParent && <span className="gauge-compact__cause" title={`Limited by ${limitingParent.name}`}>← {limitingParent.name}</span>}
          </span>
        </div>
        {editControls}
        <span className="gauge-compact__value" style={{ color: statusCssColor(status) }}>{valueDisplay}</span>
      </div>
    );
  }

  // Horizontal variant - full display (default)
  return (
    <div className={`health-bar-widget status-${status}`}>
      <span className="hud-title health-bar-title">{title}</span>

      {editControls}

      <div className="hud-header health-bar-header">
        <span className={`health-bar-value status-${status}`}>
          {valueDisplay}
        </span>
      </div>

      {segmented ? (
        <SegmentedBar
          percentage={percentage}
          segmentCount={segmentCount}
          status={status}
          isVertical={false}
        />
      ) : (
        <div className="health-bar-container">
          <div
            className={`health-bar-fill ${status}`}
            style={{ width: `${percentage}%` }}
          />
        </div>
      )}

      <div className="health-bar-status">
        <div className={`health-bar-status-display status-${status}`}>
          <span className={`status-dot status-${status}`} style={{ backgroundColor: 'currentColor' }} />
          <span>{status.toUpperCase()}</span>
        </div>
        {limitingParent && <LimitingParentLabel limitingParent={limitingParent} />}
      </div>
    </div>
  );
}
