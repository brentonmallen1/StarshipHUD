import type { AssetType } from '../../types';
import type { Weapon } from '../../hooks/useWeapon';
import { ExpandButton } from '../controls/ExpandButton';
import { getStatusLabel } from '../../utils/status';
import { StatusLabel } from './StatusLabel';
import { ArmSwitch, FireButton } from './WeaponControls';
import './WeaponCompact.css';

const AMMO_UNITS: Partial<Record<AssetType, string>> = {
  torpedo: 'torpedoes',
  missile: 'missiles',
  drone: 'drones',
  probe: 'probes',
};

/** The one thing the crew needs to know right now, plus a short caption. */
function mainFact(weapon: Weapon): { value: string; caption: string } {
  const unit = AMMO_UNITS[weapon.assetType] ?? 'rounds';
  const count = `${weapon.ammoCurrent} / ${weapon.ammoMax}`;
  const aim = weapon.currentTarget ? `Aimed at ${weapon.currentTarget.label}` : '';
  const join = (...parts: string[]) => parts.filter(Boolean).join(' · ');

  if (weapon.isInoperable) {
    return { value: getStatusLabel(weapon.status), caption: weapon.hasAmmo ? `${count} ${unit}` : '' };
  }
  if (weapon.isInCooldown) {
    return { value: `${weapon.cooldownSeconds} s`, caption: join('until ready', weapon.hasAmmo ? `${count} ${unit}` : aim) };
  }
  if (!weapon.isReady) {
    return { value: 'Not ready', caption: weapon.hasAmmo ? `${count} ${unit}` : aim };
  }
  if (weapon.hasAmmo) return { value: count, caption: join(`${unit} left`, aim) };
  return { value: 'Ready', caption: aim };
}

export function WeaponCompact({ weapon, onExpand }: { weapon: Weapon; onExpand: () => void }) {
  const fact = mainFact(weapon);
  return (
    <div className={`weapon-compact status-${weapon.status}${weapon.isFiring ? ' weapon-compact--firing' : ''}`}>
      <header className="weapon-compact__header">
        <div className="weapon-compact__identity">
          <h3 className="weapon-compact__name">{weapon.title}</h3>
          <div className="weapon-compact__status">
            <StatusLabel status={weapon.status} />
            {weapon.limitingParent && <span className="weapon-compact__cause">← {weapon.limitingParent.name}</span>}
          </div>
        </div>
        <ExpandButton onClick={onExpand} label={`Expand ${weapon.title}`} />
      </header>
      <p className="weapon-compact__fact">
        <strong>{fact.value}</strong> <span>{fact.caption}</span>
      </p>
      <footer className="weapon-compact__controls">
        <ArmSwitch weapon={weapon} />
        <FireButton weapon={weapon} />
      </footer>
    </div>
  );
}
