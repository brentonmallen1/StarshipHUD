import { useState, useEffect, useRef } from 'react';
import { useAsset, useSensorContacts } from './useShipData';
import { useUpdateAsset, useFireAsset } from './useMutations';
import { useDataPermissions } from './usePermissions';
import type { AssetType, SystemStatus, WidgetInstance } from '../types';
import { getConfig, type AssetDisplayConfig } from '../types';

const ASSET_TYPE_LABELS: Record<AssetType, string> = {
  energy_weapon: 'Energy Weapon',
  torpedo: 'Torpedo',
  drone: 'Drone',
  probe: 'Probe',
  missile: 'Missile',
  railgun: 'Railgun',
  laser: 'Laser',
  particle_beam: 'Particle Beam',
};

const FIRE_MODE_LABELS: Record<string, string> = {
  single: 'Single',
  burst: 'Burst',
  sustained: 'Sustained',
  auto: 'Auto',
};

/** State and actions of one weapon, drone or probe, shared by every view of it. */
export function useWeapon(instance: WidgetInstance, canEditData: boolean) {
  const assetId = instance.bindings.asset_id as string | undefined;
  const { data: boundAsset } = useAsset(assetId || '');
  const config = getConfig<AssetDisplayConfig>(instance.config);

  // Fetch available targets (sensor contacts)
  const { data: sensorContacts } = useSensorContacts();

  // Firing animation state
  const [isFiring, setIsFiring] = useState(false);

  // Cooldown animation state - use absolute end time for robustness
  const [cooldownProgress, setCooldownProgress] = useState(0);
  const [cooldownEndTime, setCooldownEndTime] = useState<number | null>(null);
  const cooldownTimerRef = useRef<number | null>(null);

  // Mutation and permission hooks
  const updateAsset = useUpdateAsset();
  const fireAsset = useFireAsset();
  const assetPermissions = useDataPermissions('assets');

  // Check if we can edit this asset (must be bound to a real asset, not static config)
  const canEdit = canEditData && !!assetId && !!boundAsset;

  // Use bound asset data if available, otherwise fall back to config
  const asset = boundAsset || config;

  const title = boundAsset?.name || config.title || 'Asset';
  const assetType = asset.asset_type || 'energy_weapon';
  const assetTypeLabel = ASSET_TYPE_LABELS[assetType];

  // Use effective_status for display if available
  const status = asset.status || 'operational';
  const effectiveStatus = boundAsset?.effective_status || status;
  const limitingParent = boundAsset?.limiting_parent;

  const ammoCurrent = asset.ammo_current ?? 0;
  const ammoMax = asset.ammo_max ?? 0;
  const hasAmmo = ammoMax > 0;

  const range = asset.range ?? 0;
  const rangeUnit = asset.range_unit ?? 'km';
  const hasRange = range > 0;

  const damage = asset.damage;
  const accuracy = asset.accuracy;
  const chargeTime = asset.charge_time;
  const cooldown = asset.cooldown;
  const fireMode = asset.fire_mode;

  // Check if weapon is inoperable (destroyed or offline)
  const isInoperable = effectiveStatus === 'destroyed' || effectiveStatus === 'offline';

  // Force toggles to off state when weapon is inoperable
  const isArmed = isInoperable ? false : (boundAsset?.is_armed ?? false);
  const isReady = isInoperable ? false : (boundAsset?.is_ready ?? true);

  // Calculate ammo percentage for visual indicator
  const ammoPercentage = hasAmmo ? (ammoCurrent / ammoMax) * 100 : 100;

  // Sync cooldown state from server (persists across page refreshes)
  useEffect(() => {
    const serverCooldownUntil = boundAsset?.cooldown_until;
    if (serverCooldownUntil) {
      const serverEndTime = new Date(serverCooldownUntil).getTime();
      const now = Date.now();
      if (serverEndTime > now) {
        // Server has an active cooldown - sync to it
        setCooldownEndTime(serverEndTime);
      } else {
        // Server cooldown has expired - clear local state
        setCooldownEndTime(null);
      }
    } else {
      // No server cooldown
      setCooldownEndTime(null);
    }
  }, [boundAsset?.cooldown_until]);

  // Can fire: armed AND ready AND (no ammo requirement OR has ammo) AND not inoperable AND not in cooldown
  const isInCooldown = cooldownEndTime !== null;
  const canFire = isArmed && isReady && (!hasAmmo || ammoCurrent > 0) && !isInoperable && !isInCooldown;

  // Cooldown animation effect - uses absolute end time for robustness against re-renders
  useEffect(() => {
    if (!cooldownEndTime) {
      setCooldownProgress(0);
      return;
    }

    // The GM can clear the weapon's cooldown while one is running; it still ends on time
    const duration = (cooldown ?? 0) * 1000;

    const animate = () => {
      const now = Date.now();
      const remaining = cooldownEndTime - now;

      if (remaining <= 0) {
        // Cooldown complete
        setCooldownProgress(1);
        setCooldownEndTime(null);
        return;
      }

      // Calculate progress based on how much time has elapsed
      const elapsed = duration - remaining;
      setCooldownProgress(duration > 0 ? Math.max(0, elapsed / duration) : 0);

      cooldownTimerRef.current = requestAnimationFrame(animate);
    };

    cooldownTimerRef.current = requestAnimationFrame(animate);

    return () => {
      if (cooldownTimerRef.current) {
        cancelAnimationFrame(cooldownTimerRef.current);
      }
    };
  }, [cooldownEndTime, cooldown]);

  // Fire handler
  const fire = () => {
    if (!canFire || !assetId || fireAsset.isPending) return;

    // Trigger firing animation
    setIsFiring(true);
    setTimeout(() => setIsFiring(false), 200); // Flash duration

    // Call fire mutation - start cooldown on success
    fireAsset.mutate(assetId, {
      onSuccess: () => {
        // Start cooldown timer locally using absolute end time
        if (cooldown && cooldown > 0) {
          setCooldownEndTime(Date.now() + cooldown * 1000);
        }
      },
    });
  };

  // Armed toggle handler
  const setArmed = (newArmed: boolean) => {
    if (canEdit && assetId) {
      updateAsset.mutate({ id: assetId, data: { is_armed: newArmed } });
    }
  };

  // Check field-level permissions
  const canEditArmed = canEdit && assetPermissions.fields.is_armed === 'edit';
  const canEditTarget = canEdit && assetPermissions.fields.current_target !== 'none';

  // Target handling
  const currentTargetId = boundAsset?.current_target;
  const currentTarget = sensorContacts?.find(c => c.id === currentTargetId);
  const availableTargets = sensorContacts?.filter(c => !c.lost_contact_at) || [];

  const setTarget = (targetId: string | null) => {
    if (canEdit && assetId) {
      updateAsset.mutate({ id: assetId, data: { current_target: targetId } });
    }
  };

  // Drones and probes are launched (inventory), not fired (weapons)
  const isLaunchable = assetType === 'drone' || assetType === 'probe';
  const isEmpty = hasAmmo && ammoCurrent <= 0;
  const stats: { label: string; value: string | number }[] = [];
  if (hasRange) stats.push({ label: 'Range', value: `${range} ${rangeUnit}` });
  if (damage != null) stats.push({ label: 'Damage', value: damage });
  if (accuracy != null) stats.push({ label: 'Accuracy', value: `${accuracy}%` });
  if (chargeTime != null) stats.push({ label: 'Charge', value: `${chargeTime} s` });
  if (cooldown != null) stats.push({ label: 'Cooldown', value: `${cooldown} s` });
  if (fireMode) stats.push({ label: 'Mode', value: FIRE_MODE_LABELS[fireMode] || fireMode });

  return {
    assetId,
    boundAsset,
    title,
    assetType,
    assetTypeLabel,
    ownStatus: status as SystemStatus,
    status: effectiveStatus as SystemStatus,
    limitingParent,
    ammoCurrent,
    ammoMax,
    ammoPercentage,
    hasAmmo,
    isEmpty,
    stats,
    isInoperable,
    isArmed,
    isReady,
    isInCooldown,
    cooldownProgress,
    cooldownSeconds: cooldownEndTime ? Math.max(1, Math.ceil((cooldownEndTime - Date.now()) / 1000)) : 0,
    canFire,
    isFiring,
    isFirePending: fireAsset.isPending,
    isLaunchable,
    canEdit,
    canEditArmed,
    canEditTarget,
    currentTarget,
    availableTargets,
    assetPermissions,
    updateAsset,
    fire,
    setArmed,
    setTarget,
  };
}

export type Weapon = ReturnType<typeof useWeapon>;
