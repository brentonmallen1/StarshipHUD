import type { Weapon } from '../../hooks/useWeapon';
import './WeaponControls.css';

/** Safe / Armed as two labelled halves, so the current state reads without colour. */
export function ArmSwitch({ weapon }: { weapon: Weapon }) {
  const { isArmed, setArmed, canEditArmed, isInoperable, title } = weapon;
  const disabled = !canEditArmed || isInoperable;
  return (
    <div className="arm-switch" role="group" aria-label={`${title} safety`}>
      <button type="button" aria-pressed={!isArmed} disabled={disabled} onClick={() => isArmed && setArmed(false)}>
        SAFE
      </button>
      <button type="button" className="arm-switch__armed" aria-pressed={isArmed} disabled={disabled} onClick={() => !isArmed && setArmed(true)}>
        ARMED
      </button>
    </div>
  );
}

function fireLabel(weapon: Weapon): string {
  const { isLaunchable } = weapon;
  if (weapon.isFirePending) return isLaunchable ? 'LAUNCHING' : 'FIRING';
  if (weapon.isEmpty) return 'EMPTY';
  if (weapon.isInCooldown) return 'COOLING';
  if (!weapon.isInoperable && !weapon.isReady) return 'NOT READY';
  return isLaunchable ? 'LAUNCH' : 'FIRE';
}

export function FireButton({ weapon }: { weapon: Weapon }) {
  return (
    <button
      type="button"
      className={`fire-button${weapon.canFire ? ' fire-button--ready' : ''}`}
      onClick={weapon.fire}
      disabled={!weapon.canFire || weapon.isFirePending}
    >
      {weapon.isInCooldown && (
        <span className="fire-button__cooldown" style={{ width: `${weapon.cooldownProgress * 100}%` }} />
      )}
      <span className="fire-button__text">{fireLabel(weapon)}</span>
    </button>
  );
}
