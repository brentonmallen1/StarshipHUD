import { useState } from 'react';
import { usePosture } from '../../hooks/useShipData';
import { useCurrentShipId } from '../../contexts/ShipContext';
import { useUpdatePosture } from '../../hooks/useMutations';
import type { WidgetRendererProps, Posture, RulesOfEngagement } from '../../types';
import { POSTURE_LEVELS } from '../../utils/posture';
import { WidgetDialog } from './WidgetDialog';
import { WidgetState } from './WidgetState';
import './PostureDisplayWidget.css';

const ROE_LABELS: [keyof RulesOfEngagement, string][] = [
  ['weapons_safeties', 'Weapon safeties'],
  ['comms_broadcast', 'Comms'],
  ['transponder', 'Transponder'],
  ['sensor_emissions', 'Sensors'],
];

const POSTURE_ORDER: Posture[] = ['green', 'yellow', 'red', 'general_quarters', 'silent_running'];

export function PostureDisplayWidget({ isEditing, canEditData }: WidgetRendererProps) {
  const shipId = useCurrentShipId();
  const { data: posture, isLoading, error } = usePosture();
  const updatePosture = useUpdatePosture();
  const [isOpen, setIsOpen] = useState(false);
  const handlePostureChange = (newPosture: Posture) => {
    if (posture && newPosture !== posture.posture && shipId) {
      updatePosture.mutate({
        shipId,
        posture: newPosture,
      });
    }
    setIsOpen(false);
  };

  if (isEditing) {
    return (
      <div className="posture-display-widget editing">
        <div className="hud-header posture-header">
          <h3 className="hud-title posture-title">Posture & ROE</h3>
        </div>
        <div className="posture-preview">
          <div className="hud-tile hud-tile--outlined posture-badge posture-yellow">
            <span className="posture-level">YELLOW</span>
            <span className="posture-label">Condition Yellow</span>
          </div>
          <div className="hud-row roe-section">
            <div className="roe-label">Rules of Engagement</div>
            <div className="roe-value">Defensive Only</div>
          </div>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="posture-display-widget loading">
        <div className="hud-header posture-header">
          <h3 className="hud-title posture-title">Posture & ROE</h3>
        </div>
        <WidgetState kind="loading" message="Loading posture" />
      </div>
    );
  }

  if (error || !posture) {
    return (
      <div className="posture-display-widget error">
        <div className="hud-header posture-header">
          <h3 className="hud-title posture-title">Posture & ROE</h3>
        </div>
        <WidgetState kind="error" message="Unable to load posture data" />
      </div>
    );
  }

  const postureInfo = POSTURE_LEVELS[posture.posture] || POSTURE_LEVELS.green;
  const canInteract = canEditData;

  const rules = ROE_LABELS.filter(([key]) => posture.roe?.[key]);

  return (
    <div className="posture-display-widget">
      <div className="hud-header posture-header">
        <h3 className="hud-title posture-title">Posture & ROE</h3>
      </div>

      <div className="posture-content">
        <div className="posture-selector-wrapper">
          <button
            type="button"
            className={`hud-tile hud-tile--outlined posture-badge posture-${posture.posture}${canInteract ? ' interactive' : ''}`}
            onClick={() => setIsOpen(true)}
            disabled={!canInteract || updatePosture.isPending}
            aria-haspopup="dialog"
          >
            <span className="posture-level">{postureInfo.level}</span>
            <span className="posture-label">{postureInfo.label}</span>
            {canInteract && (
              <span className="posture-change-hint">
                {updatePosture.isPending ? 'Updating...' : 'Click to change'}
              </span>
            )}
          </button>
        </div>

        <div className="posture-details">
          <p className="posture-description">{postureInfo.description}</p>

          {rules.length > 0 && (
            <dl className="roe-list" aria-label="Rules of engagement">
              {rules.map(([key, label]) => (
                <div key={key} className="hud-row roe-rule">
                  <dt className="roe-label">{label}</dt>
                  <dd className="roe-value">{posture.roe[key].replace(/_/g, ' ')}</dd>
                </div>
              ))}
            </dl>
          )}

        {posture.notes && (
          <div className="posture-notes">
            <div className="notes-label">Notes</div>
            <p className="notes-text">{posture.notes}</p>
          </div>
        )}
        </div>
      </div>

      {isOpen && (
        <WidgetDialog title="Set posture" onClose={() => setIsOpen(false)}>
          <div className="posture-options">
            {POSTURE_ORDER.map((p) => {
              const info = POSTURE_LEVELS[p];
              const isActive = p === posture.posture;
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={isActive}
                  className={`posture-option posture-${p}${isActive ? ' active' : ''}`}
                  onClick={() => handlePostureChange(p)}
                >
                  <span className="posture-option-level">{info.level}</span>
                  <span className="posture-option-label">{info.description}</span>
                </button>
              );
            })}
          </div>
        </WidgetDialog>
      )}
    </div>
  );
}
