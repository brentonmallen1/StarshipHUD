import { useState } from 'react';
import { useWeapon } from '../../hooks/useWeapon';
import { ToggleSwitch } from '../controls/InlineEditControls';
import { EditButton } from '../controls/EditButton';
import { PlayerEditModal } from '../modals/PlayerEditModal';
import { WeaponCompact } from './WeaponCompact';
import { WeaponDetails } from './WeaponDetails';
import type { WidgetRendererProps, Asset, ThreatLevel } from '../../types';
import './AssetDisplayWidget.css';

// Tallest box, in grid rows, that shows the compact view: the full view needs more height
const COMPACT_MAX_ROWS = 7;

const THREAT_LEVEL_COLORS: Record<ThreatLevel, string> = {
  hostile: 'var(--color-critical)',
  suspicious: 'var(--color-compromised)',
  unknown: 'var(--color-degraded)',
  neutral: 'var(--color-operational)',
  friendly: 'var(--color-optimal)',
};

export function AssetDisplayWidget({ instance, systemStates, isEditing, canEditData }: WidgetRendererProps) {
  const weapon = useWeapon(instance, canEditData);
  const {
    assetId, boundAsset, title, assetTypeLabel, ownStatus, status, limitingParent,
    ammoCurrent, ammoMax, ammoPercentage, hasAmmo, isEmpty, stats,
    isInoperable, isArmed, isReady, isInCooldown, cooldownProgress, canFire, isFiring, isFirePending, isLaunchable,
    canEdit, canEditArmed, canEditTarget, currentTarget, availableTargets, assetPermissions, updateAsset,
  } = weapon;
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [showTargetSelector, setShowTargetSelector] = useState(false);

  const handleSetTarget = (targetId: string | null) => {
    weapon.setTarget(targetId);
    setShowTargetSelector(false);
  };

  const handleEditSave = (data: Partial<Asset>) => {
    if (canEdit && assetId) {
      updateAsset.mutate({ id: assetId, data }, { onSuccess: () => setIsEditOpen(false) });
    }
  };

  // Determine fire/launch button label
  const getFireButtonLabel = () => {
    if (isFirePending) return isLaunchable ? 'LAUNCHING...' : 'FIRING...';
    if (!isArmed) return 'SAFE';
    if (isEmpty) return 'EMPTY';  // Check empty before cooldown
    if (isInCooldown) return 'COOLDOWN';
    if (!isReady) return 'NOT READY';
    return isLaunchable ? 'LAUNCH' : 'FIRE';
  };

  if (isEditing) {
    return (
      <div className="asset-display-widget editing">
        <div className="hud-header asset-header">
          <h3 className="hud-title asset-title">{title}</h3>
          <span className={`hud-chip asset-status status-${ownStatus}`}>{ownStatus}</span>
        </div>
        <div className="asset-type">{assetTypeLabel}</div>
        {assetId ? (
          <div className="asset-binding-info">
            Bound to: {assetId}
          </div>
        ) : (
          <div className="asset-binding-info">
            Static config (no binding)
          </div>
        )}
        <div className="asset-stats">
          {stats.slice(0, 1).map(({ label, value }) => (
            <div key={label} className="asset-stat">
              <span className="asset-stat-label">{label}</span>
              <span className="asset-stat-value">{value}</span>
            </div>
          ))}
          {hasAmmo && (
            <div className="asset-stat">
              <span className="asset-stat-label">Ammo</span>
              <span className="asset-stat-value">{ammoCurrent}/{ammoMax}</span>
            </div>
          )}
        </div>
      </div>
    );
  }

  const editModal = canEdit && (
    <PlayerEditModal
      isOpen={isEditOpen}
      dataType="assets"
      record={boundAsset ?? null}
      permissions={assetPermissions}
      onSave={handleEditSave}
      onCancel={() => setIsEditOpen(false)}
      title={`Edit ${title}`}
      isLoading={updateAsset.isPending}
      error={updateAsset.error?.message}
    />
  );

  if (instance.height <= COMPACT_MAX_ROWS) {
    return (
      <>
        <WeaponCompact weapon={weapon} onExpand={() => setIsExpanded(true)} />
        {/* One dialog at a time: Escape would close both */}
        {isExpanded && !isEditOpen && (
          <WeaponDetails
            weapon={weapon}
            systemStates={systemStates}
            onEdit={() => setIsEditOpen(true)}
            onClose={() => setIsExpanded(false)}
          />
        )}
        {editModal}
      </>
    );
  }

  return (
    <div className={`asset-display-widget status-${status} ${isFiring ? 'firing' : ''}`}>
      {/* Edit button appears when data editing is enabled */}
      {canEdit && <EditButton onClick={() => setIsEditOpen(true)} title="Edit asset data" />}

      {editModal}

      <div className="hud-header asset-header">
        <h3 className="hud-title asset-title">{title}</h3>
        <div className="asset-status-row">
          {/* Status: show effective status */}
          <span className={`hud-chip asset-status status-${status}`}>
            <span className="status-dot" />
            {status}
          </span>

          {/* Armed toggle: editable toggle or static display */}
          {canEditArmed ? (
            <ToggleSwitch
              checked={isArmed}
              onChange={weapon.setArmed}
              trueLabel="ARMED"
              falseLabel="SAFE"
              disabled={isInoperable}
            />
          ) : (
            isArmed && <span className="asset-armed-indicator">⚠ ARMED</span>
          )}

          {/* Ready state indicator */}
          {isArmed && (
            <span className={`asset-ready-indicator ${canFire ? 'ready' : 'not-ready'}`}>
              {isInCooldown ? 'CYCLING' : isEmpty ? 'EMPTY' : isReady ? 'READY' : 'NOT READY'}
            </span>
          )}
        </div>
      </div>

      {/* Limiting parent indicator */}
      {limitingParent && (
        <div className={`asset-limiting-parent status-${limitingParent.effective_status}`}>
          ← {limitingParent.name}
        </div>
      )}

      <div className="asset-type">{assetTypeLabel}</div>

      {/* Target Section */}
      {canEditTarget && (
        <div className="asset-target-section">
          {currentTarget ? (
            <div className="asset-current-target">
              <span className="target-label">TARGET:</span>
              <span
                className="target-name"
                style={{ color: THREAT_LEVEL_COLORS[currentTarget.threat_level] }}
              >
                {currentTarget.label}
              </span>
              <span className={`target-threat threat-${currentTarget.threat_level}`}>
                {currentTarget.threat_level.toUpperCase()}
              </span>
              <button
                className="hud-action target-clear-btn"
                onClick={() => handleSetTarget(null)}
                title="Clear target"
              >
                ✕
              </button>
              <button
                className="hud-action target-change-btn"
                onClick={() => setShowTargetSelector(!showTargetSelector)}
                title="Change target"
              >
                ◎
              </button>
            </div>
          ) : (
            <button
              className="hud-action target-select-btn"
              onClick={() => setShowTargetSelector(!showTargetSelector)}
              disabled={availableTargets.length === 0}
            >
              {availableTargets.length > 0 ? 'SELECT TARGET' : 'NO CONTACTS'}
            </button>
          )}

          {/* Target Selector Dropdown */}
          {showTargetSelector && availableTargets.length > 0 && (
            <div className="target-selector-dropdown">
              {availableTargets.map(contact => (
                <button
                  key={contact.id}
                  className={`target-option ${contact.id === currentTarget?.id ? 'selected' : ''}`}
                  onClick={() => handleSetTarget(contact.id)}
                  style={{ borderLeftColor: THREAT_LEVEL_COLORS[contact.threat_level] }}
                >
                  <span className="target-option-name">{contact.label}</span>
                  <span className={`target-option-threat threat-${contact.threat_level}`}>
                    {contact.threat_level}
                  </span>
                  {contact.range_km && (
                    <span className="target-option-range">{contact.range_km.toFixed(0)}km</span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className={`asset-stats ${!hasAmmo ? 'no-ammo' : ''}`}>
        {/* Ammo Bar with count */}
        {hasAmmo && (
          <div className="asset-ammo-section">
            <div className="asset-ammo-count">
              {ammoCurrent}/{ammoMax}
            </div>
            <div className="asset-ammo-bar">
              <div
                className={`asset-ammo-fill status-${status}`}
                style={{ width: `${ammoPercentage}%` }}
              />
            </div>
          </div>
        )}

        {/* FIRE BUTTON */}
        <button
          className={`hud-action asset-fire-button ${canFire ? 'ready' : 'disabled'} ${isInCooldown ? 'cooling-down' : ''}`}
          onClick={weapon.fire}
          disabled={!canFire || isFirePending}
        >
          {/* Cooldown fill animation (behind text) */}
          {isInCooldown && (
            <div
              className="fire-button-cooldown-fill"
              style={{ width: `${cooldownProgress * 100}%` }}
            />
          )}
          <span className="fire-button-text">{getFireButtonLabel()}</span>
        </button>

        {/* Combat Stats Grid */}
        <div className="asset-stat-grid">
          {stats.map(({ label, value }) => (
            <div key={label} className="asset-stat-compact">
              <span className="asset-stat-label">{label}</span>
              <span className="asset-stat-value">{value}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
