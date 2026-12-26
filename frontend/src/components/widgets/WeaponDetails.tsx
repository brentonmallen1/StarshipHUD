import type { SystemState } from '../../types';
import type { Weapon } from '../../hooks/useWeapon';
import { EditButton } from '../controls/EditButton';
import { getEffectiveStatus, getStatusLabel } from '../../utils/status';
import { StatusLabel } from './StatusLabel';
import { WidgetDialog } from './WidgetDialog';
import { ArmSwitch, FireButton } from './WeaponControls';
import './WeaponDetails.css';

interface WeaponDetailsProps {
  weapon: Weapon;
  systemStates: Map<string, SystemState>;
  onEdit: () => void;
  onClose: () => void;
}

/** Everything about one weapon: aiming, what it depends on, its numbers, and Fire. */
export function WeaponDetails({ weapon, systemStates, onEdit, onClose }: WeaponDetailsProps) {
  const { currentTarget, availableTargets, setTarget, canEditTarget, boundAsset, stats } = weapon;
  const dependencies = (boundAsset?.depends_on ?? []).flatMap((id) => systemStates.get(id) ?? []);
  // null clears the target: no use when there is nothing to aim at and nothing aimed at
  const targets = availableTargets.length > 0 || currentTarget ? [...availableTargets, null] : [];

  return (
    <WidgetDialog
      title={weapon.title}
      onClose={onClose}
      header={
        <>
          <StatusLabel status={weapon.status} />
          <ArmSwitch weapon={weapon} />
          {weapon.canEdit && <EditButton onClick={onEdit} title={`Edit ${weapon.title}`} />}
        </>
      }
    >
      <div className="weapon-details">
        <section>
          <h3>Aim at (radar contacts)</h3>
          {targets.length === 0 && <p className="weapon-details__empty">Nothing on radar</p>}
          <div className="weapon-details__targets" role="group" aria-label="Aim at">
            {targets.map((contact) => (
              <button
                key={contact?.id ?? 'none'}
                type="button"
                className="weapon-details__target"
                aria-pressed={contact ? contact.id === currentTarget?.id : !currentTarget}
                disabled={!canEditTarget}
                onClick={() => setTarget(contact?.id ?? null)}
              >
                <span className="weapon-details__radio" aria-hidden="true" />
                <span className="weapon-details__contact">{contact?.label ?? 'No target'}</span>
                {contact?.range_km != null && <span>{contact.range_km.toFixed(0)} km</span>}
                {contact && <span className={`weapon-details__threat threat-${contact.threat_level}`}>{contact.threat_level}</span>}
              </button>
            ))}
          </div>
          {dependencies.length > 0 && (
            <>
              <h3>Depends on</h3>
              <div className="weapon-details__dependencies">
                {dependencies.map((system) => {
                  const status = getEffectiveStatus(system);
                  return (
                    <StatusLabel key={system.id} status={status}>
                      {system.name} · {getStatusLabel(status)}
                    </StatusLabel>
                  );
                })}
              </div>
            </>
          )}
        </section>
        <section>
          <h3>{weapon.assetTypeLabel}</h3>
          <dl className="weapon-details__stats">
            {weapon.hasAmmo && (
              <div>
                <dt>Ammo</dt>
                <dd>{weapon.ammoCurrent} / {weapon.ammoMax}</dd>
              </div>
            )}
            {stats.map(({ label, value }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <FireButton weapon={weapon} />
        </section>
      </div>
    </WidgetDialog>
  );
}
