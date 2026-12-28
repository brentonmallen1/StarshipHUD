import type { SystemState, WidgetInstance } from '../../types';
import { useContainerDimensions } from '../../hooks/useContainerDimensions';
import { GRID_MARGIN, GRID_PADDING, GRID_ROW_HEIGHT } from '../../utils/panelGrid';
import { isUnlinked } from './widgetRegistry';
import { WidgetRenderer } from './WidgetRenderer';
import './WidgetPreview.css';

interface Props {
  instance: WidgetInstance;
  systemStates: SystemState[];
  gridColumns: number;
  gridWidth: number;
}

/** The widget as the console will show it: real data, its real size, shrunk to the pane when larger. */
export function WidgetPreview({ instance, systemStates, gridColumns, gridWidth }: Props) {
  const { containerRef, width: paneWidth, height: paneHeight, ready } = useContainerDimensions();
  const column = (gridWidth - GRID_PADDING[0] * 2 - GRID_MARGIN[0] * (gridColumns - 1)) / gridColumns;
  const width = instance.width * (column + GRID_MARGIN[0]) - GRID_MARGIN[0];
  const height = instance.height * (GRID_ROW_HEIGHT + GRID_MARGIN[1]) - GRID_MARGIN[1];
  const scale = Math.min(1, paneWidth / width, paneHeight / height);
  return (
    <div className="widget-live-preview">
      <div className="widget-live-preview__facts">
        <span className="configure-label">Preview</span>
        <span className="widget-live-preview__fact">{instance.width} × {instance.height}</span>
        <span className="widget-live-preview__fact">{Math.round(scale * 100)}%</span>
        {isUnlinked(instance) && <span className="widget-live-preview__fact widget-live-preview__fact--warning">⚠ Not linked</span>}
      </div>
      <div ref={containerRef} className="widget-live-preview__stage">
        {ready && (
          <div className="widget-live-preview__box" style={{ width, height, transform: `translate(-50%, -50%) scale(${scale})` }}>
            <WidgetRenderer
              instance={instance}
              systemStates={new Map(systemStates.map((s) => [s.id, s]))}
              isEditing
              isSelected={false}
              canEditData
            />
          </div>
        )}
      </div>
    </div>
  );
}
