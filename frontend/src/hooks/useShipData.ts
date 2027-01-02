import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { shipsApi, panelsApi, systemStatesApi, eventsApi, scenariosApi, assetsApi, cargoApi, cargoBaysApi, cargoCategoriesApi, systemCategoriesApi, cargoPlacementsApi, contactsApi, crewApi, sensorContactsApi, holomapApi, tasksApi, sectorMapApi, timersApi, turnOrderApi, authApi, liveApi, gameSessionsApi, recapApi } from '../services/api';
import { useShipContext } from '../contexts/ShipContext';
import { useIsGM } from '../contexts/RoleContext';
import type { ThreatLevel, CrewStatus, Panel, StationGroup } from '../types';
import { livePoll } from './useLiveUpdates';

/**
 * Hook to get the effective ship ID, using context or override.
 * Returns null if no ship is selected.
 */
function useEffectiveShipId(shipIdOverride?: string): string | null {
  const { shipId: contextShipId } = useShipContext();
  return shipIdOverride ?? contextShipId;
}

export function useShip(shipIdOverride?: string) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['ship', shipId],
    queryFn: () => shipsApi.get(shipId!),
    enabled: !!shipId,
  });
}

export function useShips() {
  return useQuery({
    queryKey: ['ships'],
    queryFn: () => shipsApi.list(),
  });
}

/** The ready-made ships; they only change with the app itself. */
export function useStarters() {
  return useQuery({
    queryKey: ['starters'],
    queryFn: () => shipsApi.starters(),
    staleTime: Infinity,
  });
}

export function useMyShips() {
  return useQuery({
    queryKey: ['my-ships'],
    queryFn: () => authApi.myShips(),
  });
}

export function usePosture(shipIdOverride?: string) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['posture', shipId],
    queryFn: () => shipsApi.getPosture(shipId!),
    // The sounds compare against what the ship was doing when the screen opened, so an old copy won't do
    refetchOnMount: 'always',
    refetchInterval: livePoll(3000),
    enabled: !!shipId,
  });
}

export function usePanels(shipIdOverride?: string) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['panels', shipId],
    queryFn: () => panelsApi.list(shipId!),
    enabled: !!shipId,
  });
}

export function usePanelsByStation(shipIdOverride?: string) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['panels-by-station', shipId],
    queryFn: () => panelsApi.listByStation(shipId!),
    enabled: !!shipId,
  });
}

/**
 * Panels for the player console selector: never the admin station, and for
 * players only panels whose role_visibility includes 'player'.
 */
export function useConsolePanelsByStation(shipIdOverride?: string) {
  const shipId = useEffectiveShipId(shipIdOverride);
  const isGM = useIsGM();
  return useQuery({
    queryKey: ['panels-by-station', shipId],
    queryFn: () => panelsApi.listByStation(shipId!),
    enabled: !!shipId,
    select: (byStation) => {
      const visible: Partial<Record<StationGroup, Panel[]>> = {};
      for (const [station, panels] of Object.entries(byStation) as [StationGroup, Panel[]][]) {
        if (station === 'admin') continue;
        const allowed = isGM ? panels : panels.filter((p) => p.role_visibility.includes('player'));
        if (allowed.length > 0) visible[station] = allowed;
      }
      return visible;
    },
  });
}

export function usePanel(panelId: string) {
  return useQuery({
    queryKey: ['panel', panelId],
    queryFn: () => panelsApi.get(panelId),
    enabled: !!panelId,
  });
}

export function usePanelBySlug(slug: string, shipIdOverride?: string) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['panel-by-slug', shipId, slug],
    queryFn: () => panelsApi.getBySlug(shipId!, slug),
    enabled: !!shipId && !!slug,
  });
}

export function useSystemStates(shipIdOverride?: string, options?: { refetchInterval?: number | false }) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['system-states', shipId],
    queryFn: () => systemStatesApi.list(shipId!),
    refetchInterval: options?.refetchInterval !== undefined ? options.refetchInterval : livePoll(3000),
    enabled: !!shipId,
  });
}

export function useSystemStatesMap(shipIdOverride?: string) {
  const { data: states, ...rest } = useSystemStates(shipIdOverride);

  const statesMap = useMemo(
    () => new Map(states?.map((s) => [s.id, s]) ?? []),
    [states]
  );

  return { data: statesMap, states, ...rest };
}

/** The GM's list of one type, with drafts. In a list of all types, newer events would push an old draft out of reach. */
export function useEventsOfType(type: string, shipIdOverride?: string) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['events', shipId, 'gm', type],
    queryFn: () => eventsApi.list(shipId!, { types: type, limit: 500 }),
    refetchInterval: livePoll(2000),
    enabled: !!shipId,
  });
}

/** Shown to players, the one sent last on top. Ask for few types: a burst of the others would push an open alert out. */
export function useAlertEvents(types = 'alert') {
  const shipId = useEffectiveShipId();
  return useQuery({
    queryKey: ['events', shipId, 'alerts', types],
    queryFn: () => eventsApi.list(shipId!, { types, transmitted: true, limit: 100 }),
    refetchInterval: livePoll(2000),
    enabled: !!shipId,
  });
}

/** Latest scenario runs; the server lists them for the GM only. */
export function useScenarioRuns(enabled: boolean) {
  const shipId = useEffectiveShipId();
  return useQuery({
    queryKey: ['events', shipId, 'scenario-runs'],
    queryFn: () => eventsApi.list(shipId!, { types: 'scenario_executed', limit: 10 }),
    // The sounds compare against what the ship was doing when the screen opened, so an old copy won't do
    refetchOnMount: 'always',
    refetchInterval: livePoll(3000),
    enabled: enabled && !!shipId,
  });
}

export function useShipLog(shipIdOverride?: string, limit = 250) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['ship-log', shipId, limit],
    queryFn: () => eventsApi.list(shipId!, { limit, transmitted: true }),
    refetchInterval: livePoll(3000),
    enabled: !!shipId,
  });
}

export function useScenarios(shipIdOverride?: string, options?: { enabled?: boolean }) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['scenarios', shipId],
    queryFn: () => scenariosApi.list(shipId!),
    enabled: !!shipId && (options?.enabled ?? true),
  });
}

/** Scenario runs that the GM can still undo, newest first. */
export function useUndoableRuns() {
  const shipId = useEffectiveShipId();
  return useQuery({
    queryKey: ['undoable-runs', shipId],
    queryFn: () => scenariosApi.runs(shipId!),
    refetchInterval: livePoll(5000),
    enabled: !!shipId,
  });
}

/** Player screens open now. GMs only. */
export function useOpenScreens() {
  const shipId = useEffectiveShipId();
  return useQuery({
    queryKey: ['open-screens', shipId],
    queryFn: () => liveApi.screens(shipId!),
    // Not livePoll: players come and go without a change that the stream reports
    refetchInterval: 5000,
    enabled: !!shipId,
  });
}

/** Timed scenarios with steps to come, soonest first, then those that failed. GMs only. */
export function useRunningScenarios() {
  const shipId = useEffectiveShipId();
  return useQuery({
    queryKey: ['running-scenarios', shipId],
    queryFn: () => scenariosApi.running(shipId!),
    refetchInterval: livePoll(2000),
    enabled: !!shipId,
  });
}

export function useAssets(
  shipIdOverride?: string,
  assetType?: string,
  options?: { refetchInterval?: number | false; enabled?: boolean }
) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['assets', shipId, assetType],
    queryFn: () => assetsApi.list(shipId!, assetType),
    refetchInterval: options?.refetchInterval !== undefined ? options.refetchInterval : livePoll(2000),
    enabled: !!shipId && (options?.enabled ?? true),
  });
}

export function useAsset(assetId: string) {
  return useQuery({
    queryKey: ['asset', assetId],
    queryFn: () => assetsApi.get(assetId),
    enabled: !!assetId,
  });
}

// Timers (countdown/countup displays)
/** Newest first. A GM gets all of them, a player only those with a shared recap */
export function useGameSessions() {
  const { shipId } = useShipContext();
  return useQuery({
    queryKey: ['game-sessions', shipId],
    queryFn: () => gameSessionsApi.list(shipId!),
    refetchInterval: livePoll(10000),
    enabled: !!shipId,
  });
}

/** The ship log of a session, oldest first (GM) */
export function useSessionEvents(sessionId: string | undefined) {
  return useQuery({
    queryKey: ['session-events', sessionId],
    queryFn: () => gameSessionsApi.events(sessionId!),
    refetchInterval: livePoll(10000),
    enabled: !!sessionId,
  });
}

/** What a draft would send. A 409 means that no AI model is set up */
export function useDraftPreview(sessionId: string) {
  return useQuery({
    queryKey: ['recap-preview', sessionId],
    queryFn: () => gameSessionsApi.previewDraft(sessionId),
    retry: false,
  });
}

export function useRecapSettings() {
  return useQuery({ queryKey: ['recap-settings'], queryFn: recapApi.getSettings });
}

/** What was sent to the AI model, newest first: a session's, or everything (admins) */
export function useRecapRequests(filter: { shipId: string; sessionId: string } | null) {
  return useQuery({
    queryKey: ['recap-requests', filter],
    queryFn: () => recapApi.requests(filter),
    // A GM who comes back while the model still writes must see that request
    refetchOnMount: 'always',
  });
}

/** The turn order, as players may see it with `visibleOnly` */
export function useTurnOrder({ visibleOnly }: { visibleOnly: boolean }) {
  const { shipId } = useShipContext();
  return useQuery({
    queryKey: ['turn-order', shipId, visibleOnly],
    queryFn: () => turnOrderApi.get(shipId!, visibleOnly),
    refetchInterval: livePoll(2000),
    enabled: !!shipId,
  });
}

interface UseTimersOptions {
  visibleOnly?: boolean;
  gmOnly?: boolean;  // true = GM-only, false = player-visible, undefined = all
}

export function useTimers(shipIdOverride?: string, options: UseTimersOptions = {}) {
  const shipId = useEffectiveShipId(shipIdOverride);
  const { visibleOnly = false, gmOnly } = options;
  return useQuery({
    queryKey: ['timers', shipId, visibleOnly, gmOnly],
    queryFn: () => timersApi.list(shipId!, visibleOnly, gmOnly),
    refetchInterval: livePoll(1000),  // Fast updates for real-time countdown
    enabled: !!shipId,
  });
}

export function useTimer(timerId: string) {
  return useQuery({
    queryKey: ['timer', timerId],
    queryFn: () => timersApi.get(timerId),
    refetchInterval: livePoll(1000),
    enabled: !!timerId,
  });
}

export function useCargo(shipIdOverride?: string, category?: string) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['cargo', shipId, category],
    queryFn: () => cargoApi.list(shipId!, category),
    refetchInterval: livePoll(5000),
    enabled: !!shipId,
  });
}

export function useCargoWithLocations(shipIdOverride?: string, options?: { enabled?: boolean }) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['cargo-with-locations', shipId],
    queryFn: () => cargoApi.listWithLocations(shipId!),
    refetchInterval: livePoll(5000),
    enabled: !!shipId && (options?.enabled ?? true),
  });
}

export function useCargoItem(cargoId: string) {
  return useQuery({
    queryKey: ['cargo-item', cargoId],
    queryFn: () => cargoApi.get(cargoId),
    enabled: !!cargoId,
  });
}

export function useUnplacedCargo(shipIdOverride?: string) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['cargo', shipId, null, true], // category=null, unplaced=true
    queryFn: () => cargoApi.list(shipId!, undefined, true),
    refetchInterval: livePoll(5000),
    enabled: !!shipId,
  });
}

export function useCargoBays(shipIdOverride?: string) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['cargo-bays', shipId],
    queryFn: () => cargoBaysApi.list(shipId!),
    refetchInterval: livePoll(5000),
    enabled: !!shipId,
  });
}

export function useCargoBay(bayId: string) {
  return useQuery({
    queryKey: ['cargo-bay', bayId],
    queryFn: () => cargoBaysApi.get(bayId),
    enabled: !!bayId,
  });
}

export function useCargoBayWithPlacements(bayId: string) {
  return useQuery({
    queryKey: ['cargo-bay-placements', bayId],
    queryFn: () => cargoBaysApi.getWithPlacements(bayId),
    refetchInterval: livePoll(3000), // Faster refresh for real-time collaboration
    enabled: !!bayId,
  });
}

export function useCargoPlacementsForBay(bayId: string) {
  return useQuery({
    queryKey: ['cargo-placements', bayId],
    queryFn: () => cargoPlacementsApi.list(bayId),
    refetchInterval: livePoll(3000),
    enabled: !!bayId,
  });
}

export function useCargoCategories(shipIdOverride?: string, options?: { enabled?: boolean }) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['cargo-categories', shipId],
    queryFn: () => cargoCategoriesApi.list(shipId!),
    enabled: !!shipId && (options?.enabled ?? true),
  });
}

export function useSystemCategories(shipIdOverride?: string) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['system-categories', shipId],
    queryFn: () => systemCategoriesApi.list(shipId!),
    enabled: !!shipId,
  });
}

export function useContacts(
  shipIdOverride?: string,
  threatLevel?: string,
  options?: { refetchInterval?: number | false; enabled?: boolean }
) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['contacts', shipId, threatLevel],
    queryFn: () => contactsApi.list(shipId!, threatLevel),
    refetchInterval: options?.refetchInterval !== undefined ? options.refetchInterval : livePoll(5000),
    enabled: !!shipId && (options?.enabled ?? true),
  });
}

export function useContact(contactId: string) {
  return useQuery({
    queryKey: ['contact', contactId],
    queryFn: () => contactsApi.get(contactId),
    enabled: !!contactId,
  });
}

// Crew
export function useCrew(shipIdOverride?: string, status?: CrewStatus, isNpc?: boolean) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['crew', shipId, status, isNpc],
    queryFn: () => crewApi.list(shipId!, status, isNpc),
    refetchInterval: livePoll(5000),
    enabled: !!shipId,
  });
}

export function useCrewMember(crewId: string) {
  return useQuery({
    queryKey: ['crew-member', crewId],
    queryFn: () => crewApi.get(crewId),
    enabled: !!crewId,
  });
}

// Sensor Contacts (radar/sensor display)
// Player view: only visible=true contacts
export function useSensorContacts(shipIdOverride?: string, threatLevel?: ThreatLevel) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['sensor-contacts', shipId, true, threatLevel],
    queryFn: () => sensorContactsApi.list(shipId!, true, threatLevel),
    refetchInterval: livePoll(2000),  // Fast updates for radar
    enabled: !!shipId,
  });
}

// Player view with dossiers
export function useSensorContactsWithDossiers(shipIdOverride?: string, threatLevel?: ThreatLevel) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['sensor-contacts-dossiers', shipId, true, threatLevel],
    queryFn: () => sensorContactsApi.listWithDossiers(shipId!, true, threatLevel),
    refetchInterval: livePoll(2000),
    enabled: !!shipId,
  });
}

// GM view: all contacts (visible + hidden)
export function useAllSensorContacts(shipIdOverride?: string, threatLevel?: ThreatLevel) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['sensor-contacts-all', shipId, threatLevel],
    queryFn: () => sensorContactsApi.list(shipId!, undefined, threatLevel),
    refetchInterval: livePoll(3000),
    enabled: !!shipId,
  });
}

// GM view with dossiers
export function useAllSensorContactsWithDossiers(shipIdOverride?: string, threatLevel?: ThreatLevel) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['sensor-contacts-all-dossiers', shipId, threatLevel],
    queryFn: () => sensorContactsApi.listWithDossiers(shipId!, undefined, threatLevel),
    refetchInterval: livePoll(3000),
    enabled: !!shipId,
  });
}

export function useSensorContact(contactId: string) {
  return useQuery({
    queryKey: ['sensor-contact', contactId],
    queryFn: () => sensorContactsApi.get(contactId),
    enabled: !!contactId,
  });
}

// Holomap hooks
export function useHolomapLayers(shipIdOverride?: string, visibleOnly = false) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['holomap-layers', shipId, visibleOnly],
    queryFn: () => holomapApi.listLayers(shipId!, visibleOnly),
    refetchInterval: livePoll(5000),
    enabled: !!shipId,
  });
}

export function useHolomapLayer(layerId: string, visibleMarkersOnly = false) {
  return useQuery({
    queryKey: ['holomap-layer', layerId, visibleMarkersOnly],
    queryFn: () => holomapApi.getLayer(layerId, visibleMarkersOnly),
    enabled: !!layerId,
    refetchInterval: livePoll(3000),  // More frequent for marker updates
  });
}

export function useAllHolomapMarkers(shipIdOverride?: string) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['holomap-all-markers', shipId],
    queryFn: () => holomapApi.listAllMarkers(shipId!),
    enabled: !!shipId,
  });
}

// System states filtered by category (for EnvironmentSummaryWidget)
export function useSystemStatesByCategory(category: string, shipIdOverride?: string) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['system-states', shipId, category],
    queryFn: () => systemStatesApi.list(shipId!, category),
    refetchInterval: livePoll(3000),
    enabled: !!shipId && !!category,
  });
}

// Transmissions for player view (only transmitted=true)
export function useTransmissions(shipIdOverride?: string, limit = 20) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['transmissions', shipId, limit, 'transmitted'],
    queryFn: () => eventsApi.list(shipId!, { limit, types: 'transmission_received', transmitted: true }),
    refetchInterval: livePoll(2000),
    enabled: !!shipId,
  });
}

// All transmissions for GM view (includes drafts)
export function useAllTransmissions(shipIdOverride?: string) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['transmissions-all', shipId],
    queryFn: () => eventsApi.list(shipId!, { limit: 500, types: 'transmission_received' }),
    refetchInterval: livePoll(3000),
    enabled: !!shipId,
  });
}

// Tasks
export function useTasks(shipIdOverride?: string, station?: string, visible?: boolean) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['tasks', shipId, station, visible],
    queryFn: () => tasksApi.list(shipId!, station, undefined, visible),
    refetchInterval: livePoll(3000),
    enabled: !!shipId,
  });
}

export function useTask(taskId: string) {
  return useQuery({
    queryKey: ['task', taskId],
    queryFn: () => tasksApi.get(taskId),
    enabled: !!taskId,
  });
}

// Sector Maps
export function useSectorMaps(shipIdOverride?: string) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['sector-maps', shipId],
    queryFn: () => sectorMapApi.list(shipId!),
    enabled: !!shipId,
  });
}

export function useSectorMap(mapId: string) {
  return useQuery({
    queryKey: ['sector-map', mapId],
    queryFn: () => sectorMapApi.get(mapId, false),
    enabled: !!mapId,
  });
}

export function useActiveSectorMap(shipIdOverride?: string) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['sector-map-active', shipId],
    queryFn: () => sectorMapApi.getActive(shipId!, true).catch(() => null),
    refetchInterval: livePoll(5000),
    enabled: !!shipId,
  });
}

export function useSectorSprites(shipIdOverride?: string) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['sector-sprites', shipId],
    queryFn: () => sectorMapApi.listSprites(shipId!),
    enabled: !!shipId,
  });
}

export function useGmWaypointPresets(shipIdOverride?: string) {
  const shipId = useEffectiveShipId(shipIdOverride);
  return useQuery({
    queryKey: ['gm-waypoint-presets', shipId],
    queryFn: () => sectorMapApi.listGmPresets(shipId!),
    enabled: !!shipId,
  });
}
