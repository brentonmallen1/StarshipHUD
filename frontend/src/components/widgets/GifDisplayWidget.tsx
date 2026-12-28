import type { WidgetRendererProps } from '../../types';
import { getConfig } from '../../types';
import type { GifDisplayConfig } from '../../types';
import { useBoundSystem } from '../../hooks/useBoundSystem';
import { GIF_DISPLAY_DEFAULTS } from '../../types';
import './GifDisplayWidget.css';

const STATUS_OPACITY: Record<string, number> = {
  optimal: 1.0,
  operational: 1.0,
  degraded: 0.8,
  compromised: 0.6,
  critical: 0.5,
  destroyed: 0.2,
  offline: 0.15,
};

export function GifDisplayWidget({
  instance,
  systemStates,
}: WidgetRendererProps) {
  const config = getConfig<GifDisplayConfig>(instance.config);
  const imageUrl = config.image_url;
  const objectFit = config.object_fit ?? GIF_DISPLAY_DEFAULTS.object_fit;
  const baseOpacity = config.opacity ?? GIF_DISPLAY_DEFAULTS.opacity;
  const statusDim = config.status_dim ?? GIF_DISPLAY_DEFAULTS.status_dim;

  const { status } = useBoundSystem(instance, systemStates, 'operational');

  const statusOpacity = statusDim ? (STATUS_OPACITY[status] ?? 1) : 1;
  const effectiveOpacity = baseOpacity * statusOpacity;

  const statusFilter =
    statusDim && (status === 'destroyed' || status === 'offline')
      ? 'saturate(0.2) brightness(0.4)'
      : statusDim && status === 'critical'
        ? 'saturate(0.6) brightness(0.8)'
        : undefined;

  if (!imageUrl) {
    return (
      <div className="gif-display-widget gif-display-widget--empty">
        <span className="gif-display-widget__empty-text">NO IMAGE</span>
      </div>
    );
  }

  return (
    <div
      className={`gif-display-widget ${statusDim ? `status-${status}` : ''}`}
    >
      <img
        src={imageUrl}
        alt=""
        className="gif-display-widget__image"
        style={{
          objectFit,
          opacity: effectiveOpacity,
          filter: statusFilter,
        }}
      />
    </div>
  );
}
