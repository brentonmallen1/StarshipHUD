// Core types for the Starship HUD

export * from './widget-configs';

export type SystemStatus =
  | 'optimal'
  | 'operational'
  | 'degraded'
  | 'compromised'
  | 'critical'
  | 'destroyed'
  | 'offline';

export type StationGroup =
  | 'command'
  | 'engineering'
  | 'sensors'
  | 'tactical'
  | 'life_support'
  | 'communications'
  | 'operations'
  | 'admin';

export type Role = 'admin' | 'gm' | 'player';

export type Posture = 'green' | 'yellow' | 'red' | 'silent_running' | 'general_quarters';

export type EventSeverity = 'info' | 'warning' | 'critical';

/** Body of a PATCH: leave a field out to keep it, send null to clear it. `undefined` is not sent. */
export type Patch<T> = { [K in keyof T]?: T[K] | null };

// Ship
/** Visual theme for every console on a ship; chosen by the GM */
export type ThemePreset = 'baseline' | 'amber' | 'tactical' | 'phosphor' | 'holo';

export interface Ship {
  id: string;
  name: string;
  ship_class?: string;
  registry?: string;
  description?: string;
  attributes?: Record<string, string | number | boolean>;
  theme_preset: ThemePreset;
  created_at: string;
  updated_at: string;
}

export interface ShipUpdate {
  name?: string;
  ship_class?: string | null;
  registry?: string | null;
  description?: string | null;
  attributes?: Record<string, string | number | boolean>;
  theme_preset?: ThemePreset;
}

export interface ShipCreate {
  name: string;
  ship_class?: string | null;
  registry?: string | null;
  description?: string | null;
  attributes?: Record<string, string | number | boolean>;
  /** Without one, the ship is blank */
  starter?: Starter | null;
}

export type Starter = 'explorer' | 'freighter' | 'corvette';

export interface StarterInfo {
  id: Starter;
  name: string;
  ship_class: string;
  registry: string;
  description: string;
  consoles: string[];
  /** Pictures as data URLs, bow at the top */
  decks: string[];
  hidden_decks: string[];
}

// Panel
export interface Panel {
  id: string;
  ship_id: string;
  name: string;
  slug: string;
  station_group: StationGroup;
  role_visibility: Role[];
  sort_order: number;
  icon_id?: string;
  description?: string;
  grid_columns: number;
  grid_rows: number;
  compact_type: 'vertical' | 'none';
  created_at: string;
  updated_at: string;
}

export interface PanelWithWidgets extends Panel {
  widgets: WidgetInstance[];
}

// Widget Instance
export interface WidgetInstance {
  id: string;
  panel_id: string;
  widget_type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  config: Record<string, unknown>;
  bindings: WidgetBindings;
  label?: string | null;
  created_at: string;
  updated_at: string;
}

export interface WidgetBindings {
  system_state_id?: string;
  system_state_ids?: string[];
  dataset_id?: string;
  asset_id?: string;
  [key: string]: unknown;
}

// Limiting Parent (for cascaded status effects)
export interface LimitingParent {
  id: string;
  name: string;
  effective_status: string;
}

// Custom status thresholds for discrete value systems (e.g., hull 0-6, shields 0-3)
// Maps status name to minimum value for that status
export type StatusThresholds = Partial<Record<SystemStatus, number>>;

// System State
export interface SystemState {
  id: string;
  ship_id: string;
  name: string;
  status: SystemStatus;
  value: number;
  max_value: number;
  unit: string;
  category?: string;
  category_id?: string;
  depends_on: string[];
  status_thresholds?: StatusThresholds | null;  // Custom thresholds for discrete values
  effective_status?: SystemStatus;  // Computed: status capped by parent dependencies
  limiting_parent?: LimitingParent;  // Parent system causing the status cap (if any)
  created_at: string;
  updated_at: string;
}

export interface SystemStateCreate {
  id?: string;  // Optional custom ID
  ship_id: string;
  name: string;
  status?: SystemStatus;
  value?: number;
  max_value?: number;
  unit?: string;
  category?: string;
  category_id?: string;
  depends_on?: string[];
  status_thresholds?: StatusThresholds | null;
}

// Asset (weapons, drones, probes)
export type AssetType =
  | 'energy_weapon'
  | 'torpedo'
  | 'missile'
  | 'railgun'
  | 'laser'
  | 'particle_beam'
  | 'drone'
  | 'probe';

export type FireMode = 'single' | 'burst' | 'sustained' | 'auto';

export type MountLocation = 'port' | 'starboard' | 'dorsal' | 'ventral' | 'fore' | 'aft';

export interface Asset {
  id: string;
  ship_id: string;
  name: string;
  asset_type: AssetType;
  status: SystemStatus;
  // Ammo/Resources
  ammo_current: number;
  ammo_max: number;
  ammo_type?: string;
  // Combat Stats
  range: number;
  range_unit: string;
  damage?: number;
  accuracy?: number;
  // Timing
  charge_time?: number;
  cooldown?: number;
  // Weapon Mode
  fire_mode?: FireMode;
  // State
  is_armed: boolean;
  is_ready: boolean;
  current_target?: string;
  cooldown_until?: string;  // ISO timestamp when weapon will be ready again
  // Mount/Location
  mount_location?: MountLocation;
  // Dependencies (system state IDs this asset depends on)
  depends_on: string[];
  effective_status?: SystemStatus;  // Computed: status capped by parent systems
  limiting_parent?: LimitingParent;  // System causing the status cap (if any)
  created_at: string;
  updated_at: string;
}

// Cargo size classes for polyomino system
export type CargoSizeClass = 'tiny' | 'x_small' | 'small' | 'medium' | 'large' | 'x_large' | 'huge';

// Cargo bay sizes
export type CargoBaySize = 'small' | 'medium' | 'large' | 'custom';

// Cargo Category
export interface CargoCategory {
  id: string;
  ship_id: string;
  name: string;
  color: string;
  created_at: string;
  updated_at: string;
}

// System Category
export interface SystemCategory {
  id: string;
  ship_id: string;
  name: string;
  color: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

// Cargo
export interface Cargo {
  id: string;
  ship_id: string;
  name: string;
  category_id?: string;
  notes?: string;
  color?: string; // Custom color (overrides category color)
  size_class: CargoSizeClass;
  shape_variant: number;
  created_at: string;
  updated_at: string;
  // Deprecated fields (kept for backward compatibility during migration)
  category?: string;
  quantity?: number;
  unit?: string;
  description?: string;
  value?: number;
  location?: string;
}

// Cargo with placement location (from joined cargo_placements + cargo_bays)
export interface CargoWithLocation extends Cargo {
  bay_id?: string;
  bay_name?: string;
}

// Cargo Bay (polyomino grid container)
export interface CargoBay {
  id: string;
  ship_id: string;
  name: string;
  bay_size: CargoBaySize;
  width: number;
  height: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

// Cargo Placement (position of cargo in a bay)
export interface CargoPlacement {
  id: string;
  cargo_id: string;
  bay_id: string;
  x: number;
  y: number;
  rotation: number; // 0, 90, 180, 270
  created_at: string;
  updated_at: string;
}

// Cargo placement with embedded cargo details
export interface CargoPlacementWithCargo extends CargoPlacement {
  cargo: {
    id: string;
    name: string;
    category_id?: string;
    category_name?: string;
    category_color?: string;
    notes?: string;
    color?: string;
    size_class: CargoSizeClass;
    shape_variant: number;
    // Deprecated fields
    category?: string;
    quantity?: number;
    unit?: string;
    description?: string;
    value?: number;
    location?: string;
  };
}

// Cargo bay with all placements
export interface CargoBayWithPlacements extends CargoBay {
  placements: CargoPlacementWithCargo[];
}

// Contact threat level type
export type ThreatLevel = 'friendly' | 'neutral' | 'suspicious' | 'hostile' | 'unknown';

/** Someone in the turn order. The name is a copy, so they need not exist anywhere else */
export interface TurnEntry {
  id: string;
  name: string;
  side: ThreatLevel;
  /** Kept from players. They still take their turn */
  hidden: boolean;
  /** Their turn in this round is over */
  acted: boolean;
}

export type TurnEntryCreate = Pick<TurnEntry, 'name' | 'side' | 'hidden'>;

export interface TurnOrder {
  /** Turn mode. Players get no entries while it is off */
  active: boolean;
  round: number;
  /** For players null while someone hidden acts */
  current_id: string | null;
  entries: TurnEntry[];
}

// Contact (NPC dossier)
export interface Contact {
  id: string;
  ship_id: string;
  name: string;
  affiliation?: string;
  threat_level: ThreatLevel;
  role?: string;
  notes?: string;
  image_url?: string;
  tags: string[];
  last_contacted_at?: string;
  created_at: string;
  updated_at: string;
}

// Crew Status type (duty-focused)
export type CrewStatus =
  | 'fit_for_duty'
  | 'light_duty'
  | 'incapacitated'
  | 'critical'
  | 'deceased'
  | 'on_leave'
  | 'missing';

// Crew Member
export interface Crew {
  id: string;
  ship_id: string;
  name: string;
  role?: string;
  status: CrewStatus;
  player_name?: string;
  user_id?: string;
  default_panel_id?: string;
  is_npc: boolean;
  notes?: string;
  /** False keeps them out of what the AI reads. Players always get true */
  in_recap: boolean;
  condition_tags: string[];
  created_at: string;
  updated_at: string;
}

// Sensor Contact (radar/sensor display)
// Uses ThreatLevel from contacts for consistency
export interface SensorContact {
  id: string;
  ship_id: string;
  label: string;
  contact_id?: string;
  confidence: number;
  threat_level: ThreatLevel;
  bearing_deg?: number;
  range_km?: number;
  vector?: string;
  signal_strength?: number;
  notes?: string;
  visible: boolean;
  first_detected_at: string;
  last_updated_at: string;
  lost_contact_at?: string;
}

export interface SensorContactWithDossier extends SensorContact {
  dossier?: Contact;
}

export interface SensorContactCreate {
  id?: string;
  ship_id: string;
  label: string;
  contact_id?: string;
  confidence?: number;
  threat_level?: ThreatLevel;
  bearing_deg?: number;
  range_km?: number;
  vector?: string;
  signal_strength?: number;
  notes?: string;
  visible?: boolean;
}

export interface SensorContactUpdate {
  label?: string;
  contact_id?: string | null;
  confidence?: number;
  threat_level?: ThreatLevel;
  bearing_deg?: number;
  range_km?: number;
  vector?: string | null;
  signal_strength?: number | null;
  notes?: string | null;
  visible?: boolean;
}

// Event
export interface ShipEvent {
  id: string;
  ship_id: string;
  type: string;
  severity: EventSeverity;
  message: string;
  data: Record<string, unknown>;
  transmitted: boolean;
  /** When the GM showed an entry that was written earlier */
  transmitted_at?: string | null;
  source: string;
  created_at: string;
}

// Transmission types
export type TransmissionChannel = 'distress' | 'hail' | 'internal' | 'broadcast' | 'encrypted' | 'unknown';

export type DecryptionDifficulty = 'easy' | 'medium' | 'hard';

export interface TransmissionData {
  sender_id?: string;
  sender_name: string;
  channel: TransmissionChannel;
  encrypted: boolean;
  signal_strength: number;
  frequency?: string;
  text: string;
  // Minigame fields (only relevant when encrypted=true)
  difficulty?: DecryptionDifficulty;
  decrypted?: boolean;
  decryption_attempts?: number;
  decryption_locked?: boolean;
  decryption_cooldown_until?: string;
  minigame_seed?: number;
}

// Decryption minigame result
export interface DecryptionResult {
  success: boolean;
  progress: number;           // 0.0 to 1.0
  revealed_chunks: string[];  // Partial text reveals during gameplay
  mistakes: number;
  time_ms: number;
  detection_risk: number;     // 0.0 to 1.0
  score: number;
}

// Scenario
export interface ScenarioAction {
  type: string;
  target?: string;
  value?: unknown;
  data?: Record<string, unknown>;
}

export interface Scenario {
  id: string;
  ship_id: string;
  name: string;
  description?: string;
  actions: ScenarioAction[];
  position: number;
  created_at: string;
  updated_at: string;
}

export interface ScenarioCreate {
  ship_id: string;
  name: string;
  description?: string;
  actions: ScenarioAction[];
}

export interface ScenarioUpdate {
  name?: string;
  description?: string | null;
  actions?: ScenarioAction[];
}

export interface AudioCommand {
  command: 'play' | 'stop';
  audio_url?: string;
  loop?: boolean;
  name?: string;
}

export interface ScenarioExecuteResult {
  scenario_id: string;
  success: boolean;
  actions_executed: number;
  events_emitted: string[];
  errors: string[];
  /** Timed steps that the server still runs */
  steps_to_come: number;
}

/** A timed scenario with steps to come, or one that failed at a later step */
export interface RunningScenario {
  id: string;
  scenario_name: string;
  started_at: string;
  /** null: it failed, so nothing more runs */
  next_at: string | null;
  steps_done: number;
  /** `at`: seconds after the start */
  steps: { at: number; lines: string[] }[];
  error: string | null;
}

// Scenario Rehearsal Types
export interface SystemStatePreview {
  system_id: string;
  system_name: string;
  before_status: string;
  before_value: number;
  after_status: string;
  after_value: number;
  max_value: number;
}

export interface PosturePreview {
  before_posture: string;
  after_posture: string;
}

export interface EventPreview {
  type: string;
  severity: string;
  message: string;
}

export interface TransmissionPreview {
  sender_name: string;
  channel: string;
  text: string;
}

export interface TogglePreview {
  target_type: string;
  target_id: string;
  target_name: string;
  before_visible: boolean;
  after_visible: boolean;
}

export interface ScenarioRehearsalResult {
  scenario_id: string;
  scenario_name: string;
  can_execute: boolean;
  system_changes: SystemStatePreview[];
  posture_change?: PosturePreview;
  events_preview: EventPreview[];
  transmissions_preview: TransmissionPreview[];
  toggles_preview: TogglePreview[];
  errors: string[];
  warnings: string[];
}

/** A player's screen that is open now, as the GM sees it */
export interface OpenScreen {
  id: string;
  name: string | null;
  /** null: still choosing a console */
  panel_name: string | null;
}

// Scenario Undo Types
/** The fields a scenario can change; only those of the change's kind are set. */
export interface UndoState {
  status: SystemStatus | null;
  value: number | null;
  posture: Posture | null;
  visible: boolean | null;
}

export interface UndoChange {
  kind: 'system' | 'posture' | 'hail' | 'transmission' | 'holomap_marker' | 'sensor_contact';
  target_id: string;
  name: string;
  /** null: deleted since the run, so the undo skips it */
  now: UndoState | null;
  after_undo: UndoState;
  set_by_scenario: UndoState;
  changed_since: boolean;
  /** Systems only */
  max_value: number | null;
}

/** A past scenario run that can still be undone */
export interface ScenarioRunRecord {
  id: string;
  scenario_name: string;
  created_at: string;
  changes: UndoChange[];
  events: EventPreview[];
  sounds: string[];
}

// Timer (Countdown/Countup Display)
export type TimerDirection = 'countdown' | 'countup';
export type TimerDisplayPreset = 'full' | 'time_only' | 'title_only';

export interface Timer {
  id: string;
  ship_id: string;
  label: string;
  direction: TimerDirection;
  end_time?: string;  // ISO timestamp (countdown only)
  start_time?: string;  // ISO timestamp (countup only)
  duration_seconds?: number;  // Original duration for reset (countdown only)
  severity: EventSeverity;
  scenario_id?: string;  // Countdown only
  visible: boolean;
  display_preset: TimerDisplayPreset;
  gm_only: boolean;
  auto_trigger: boolean;  // false: the scenario waits for the GM at zero
  fired_at?: string;  // ISO timestamp once the countdown has gone off
  paused_at?: string;  // ISO timestamp if paused
  created_at: string;
  updated_at: string;
}

export interface TimerCreate {
  ship_id: string;
  label: string;
  direction?: TimerDirection;
  end_time?: string;  // Either end_time or duration_seconds (countdown)
  duration_seconds?: number;  // Countdown only
  start_time?: string;  // Countup only
  severity?: EventSeverity;
  scenario_id?: string;  // Countdown only
  visible?: boolean;
  display_preset?: TimerDisplayPreset;
  gm_only?: boolean;
  auto_trigger?: boolean;
}

export interface TimerUpdate {
  label?: string;
  direction?: TimerDirection;
  end_time?: string;
  start_time?: string;
  duration_seconds?: number;
  severity?: EventSeverity;
  scenario_id?: string | null;  // null removes the scenario
  visible?: boolean;
  display_preset?: TimerDisplayPreset;
  gm_only?: boolean;
  auto_trigger?: boolean;
  paused_at?: string;
}

// Bulk Reset Types
export interface SystemResetSpec {
  system_id: string;
  target_status?: string;
  target_value?: number;
}

export interface BulkResetRequest {
  ship_id: string;
  reset_all?: boolean;
  systems?: SystemResetSpec[];
  emit_event?: boolean;
}

export interface BulkResetResult {
  systems_reset: number;
  event_id?: string;
  errors: string[];
}

// Posture State
export interface PostureState {
  ship_id: string;
  posture: Posture;
  posture_set_at: string;
  posture_set_by: string;
  roe: RulesOfEngagement;
  hail_active: boolean;
  notes?: string;
  updated_at: string;
}

export interface RulesOfEngagement {
  weapons_safeties: 'on' | 'off';
  comms_broadcast: 'open' | 'encrypted' | 'silent';
  transponder: 'active' | 'masked' | 'off';
  sensor_emissions: 'standard' | 'reduced' | 'passive_only';
}

// Holomap Types
export type MarkerType = 'breach' | 'fire' | 'hazard' | 'crew' | 'objective' | 'damage' | 'other';

export interface HolomapLayer {
  id: string;
  ship_id: string;
  name: string;
  image_url: string;
  deck_level?: string;
  sort_order: number;
  visible: boolean;
  image_scale: number;
  image_offset_x: number;
  image_offset_y: number;
  created_at: string;
  updated_at: string;
}

export interface HolomapImageUploadResponse {
  image_url: string;
  filename: string;
  width: number;
  height: number;
  aspect_ratio: number;
}

export interface HolomapMarker {
  id: string;
  layer_id: string;
  type: MarkerType;
  x: number;  // 0-1 normalized
  y: number;  // 0-1 normalized
  severity?: EventSeverity;
  label?: string;
  description?: string;
  linked_incident_id?: string;
  linked_task_id?: string;
  visible: boolean;  // Whether marker is visible to players
  created_at: string;
  updated_at: string;
}

export interface HolomapLayerWithMarkers extends HolomapLayer {
  markers: HolomapMarker[];
}

// Task Types
export type TaskStatus = 'pending' | 'active' | 'succeeded' | 'failed' | 'expired';

export interface Task {
  id: string;
  ship_id: string;
  incident_id?: string;
  title: string;
  description?: string;
  station: string;
  status: TaskStatus;
  time_limit?: number;
  expires_at?: string;
  claimed_by?: string;
  started_at?: string;
  completed_at?: string;
  on_success: Record<string, unknown>[];
  on_failure: Record<string, unknown>[];
  on_expire: Record<string, unknown>[];
  visible: boolean;
  created_at: string;
}

// Sector Map
export type SpriteCategory = 'celestial' | 'station' | 'ship' | 'hazard' | 'other';
export type VisibilityState = 'visible' | 'hidden' | 'anomaly';

export interface SectorMap {
  id: string;
  ship_id: string;
  name: string;
  description?: string;
  hex_size: number;
  grid_width: number;
  grid_height: number;
  grid_radius: number;
  background_color: string;
  background_image_url?: string | null;
  bg_scale: number;
  bg_rotation: number;
  bg_offset_x: number;
  bg_offset_y: number;
  bg_opacity: number;
  grid_visible: boolean;
  grid_color: string;
  grid_opacity: number;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface SectorSprite {
  id: string;
  ship_id: string;
  name: string;
  category: SpriteCategory;
  image_url: string;
  default_locked: boolean;
  created_at: string;
  updated_at: string;
}

export interface SectorMapObject {
  id: string;
  map_id: string;
  sprite_id?: string;
  hex_q: number;
  hex_r: number;
  label?: string;
  description?: string;
  scale: number;
  rotation: number;
  visibility_state: VisibilityState;
  locked: boolean;
  created_at: string;
  updated_at: string;
}

export interface SectorWaypoint {
  id: string;
  map_id: string;
  hex_q: number;
  hex_r: number;
  label?: string;
  color: string;
  symbol: string;
  text_color: string;
  background_color: string | null;
  show_label: boolean;
  created_by: 'gm' | 'player';
  created_at: string;
  updated_at: string;
}

export interface GmWaypointPreset {
  id: string;
  ship_id: string;
  name: string | null;
  color: string;
  symbol: string;
  is_pinned: boolean;
  pin_order: number | null;
  text_color: string;
  background_color: string | null;
  show_label: boolean;
  created_at: string;
  updated_at: string;
}

export interface SectorMapWithObjects extends SectorMap {
  objects: SectorMapObject[];
  sprites: SectorSprite[];
  waypoints: SectorWaypoint[];
}

// Widget Registry Types
export interface WidgetRendererProps {
  instance: WidgetInstance;
  systemStates: Map<string, SystemState>;
  isSelected: boolean;
  canEditData: boolean;
  /** The box is short enough for the compact view (`WidgetTypeDefinition.isCompact`) */
  isCompact?: boolean;
  /**
   * Persist a runtime config change made from inside the widget. Send only the
   * keys that changed: the host merges the patch into the latest stored config.
   */
  onConfigChange?: (patch: Record<string, unknown>) => void;
}

/**
 * Widget tags for sub-grouping within categories
 */
export type WidgetTag =
  | 'structural' | 'decorative'           // layout
  | 'gauge' | 'status' | 'media' | 'overview'  // display
  | 'feed' | 'tracker' | 'utility'        // interactive
  | 'timing' | 'atmosphere';              // gm

export interface WidgetTypeDefinition {
  type: string;
  name: string;
  description: string;
  category: 'display' | 'interactive' | 'layout' | 'specialized' | 'gm';
  tags?: WidgetTag[];
  minWidth: number;
  minHeight: number;
  defaultWidth: number;
  defaultHeight: number;
  Renderer: React.ComponentType<WidgetRendererProps>;
  /**
   * Type-specific fields for the widget config modal. Omit for widgets with
   * nothing to configure beyond label/binding.
   */
  ConfigEditor?: React.ComponentType<WidgetConfigEditorProps>;
  /**
   * Default config values. New widgets are created with a copy of this, the
   * config modal starts its draft from it, and the renderer falls back to the
   * same object (see `*_DEFAULTS` in types/widget-configs.ts).
   */
  defaultConfig?: Record<string, unknown>;
  /**
   * What the widget shows, and so which system picker its settings offer:
   * 'system' — one system; 'optional-system' — a system is optional (e.g. only
   * used to dim by status); 'asset' — one asset, picked in its own ConfigEditor;
   * 'none' (default) — nothing. An unset 'system' or 'asset' is marked "not linked".
   */
  binding?: WidgetBindingKind;
  /**
   * Whether this instance shows its compact view, decided by its height in grid
   * rows. Kept here so the panel editor previews exactly what players will see.
   */
  isCompact?: (instance: WidgetInstance) => boolean;
}

export type WidgetBindingKind = 'none' | 'system' | 'optional-system' | 'asset';

/**
 * Props for a widget's `ConfigEditor`. Editors are controlled: they render
 * from `config` and report edits as partial patches; the modal owns saving.
 */
export interface WidgetConfigEditorProps<C = Record<string, unknown>> {
  /** The widget being configured (id, type, size; stored config is in `config`). */
  widget: WidgetInstance;
  /** Draft config: the type's `defaultConfig` overlaid with the stored config and edits so far. */
  config: C;
  /** Merge a partial patch into the draft config. Set a key to `undefined` to remove it. */
  onChange: (patch: Partial<C>) => void;
  /** Draft bindings (for editors that bind something other than a system, e.g. an asset). */
  bindings: WidgetBindings;
  onBindingsChange: (patch: Partial<WidgetBindings>) => void;
  /** All system states for the ship (for editors that pick systems, e.g. shield segments). */
  systemStates: SystemState[];
}

// Authentication & User Management Types

export interface User {
  id: string;
  username: string;
  display_name: string;
  role: Role;
  is_active: boolean;
  must_change_password: boolean;
  last_login_at?: string;
  created_at: string;
  updated_at: string;
}

export interface UserPublic {
  id: string;
  username: string;
  display_name: string;
  role: Role;
  must_change_password: boolean;
}

export interface UserCreate {
  username: string;
  display_name: string;
  role?: Role;
}

export interface UserCreateResponse extends User {
  temporary_password: string;
}

export interface UserUpdate {
  username?: string;
  display_name?: string;
  role?: Role;
  is_active?: boolean;
}

export interface LoginRequest {
  username: string;
  password: string;
}

export interface LoginResponse {
  user: UserPublic;
  message: string;
}

export interface ChangePasswordRequest {
  current_password: string;
  new_password: string;
}

export interface ResetPasswordResponse {
  temporary_password: string;
  message: string;
}

export interface AuthStatus {
  auth_enabled: boolean;
  session_lifetime_days: number;
}

export interface ShipAccess {
  id: string;
  user_id: string;
  ship_id: string;
  role_override?: Role;
  can_edit: boolean;
  created_at: string;
}

export interface ShipAccessWithUser extends ShipAccess {
  username: string;
  display_name: string;
  user_role: Role;
}

export interface ShipAccessCreate {
  user_id: string;
  role_override?: Role;
  can_edit?: boolean;
}

export interface ShipAccessUpdate {
  role_override?: Role;
  can_edit?: boolean;
}

export interface ShipAccessWithShip extends ShipAccess {
  ship_name: string;
  ship_class: string | null;
  ship_registry: string | null;
}

// Ship access for current user (from /auth/my-ships)
export interface MyShipAccess {
  ship_id: string;
  ship_name: string;
  ship_class: string | null;
  ship_registry: string | null;
  role_override: Role | null;
  can_edit: boolean;
  default_panel_id: string | null;
  default_panel_slug: string | null;
}

// A session is one evening of play, not a login
export interface GameSession {
  id: string;
  ship_id: string;
  number: number;
  title: string | null;
  started_at: string;
  ended_at: string | null;
  recap: string;
  /** Players see the session from then on */
  shared_at: string | null;
  /** Counted when the session ends */
  highlights: SessionHighlights | null;
  created_at: string;
  updated_at: string;
}

export interface SessionHighlights {
  shots_by_weapon: Record<string, number>;
  closest_call: { system: string; status: SystemStatus } | null;
  /** Seconds */
  longest_red_alert: number;
}

/** App-wide. The key never comes back from the server */
export interface RecapSettings {
  base_url: string | null;
  model: string | null;
  has_key: boolean;
  system_prompt: string;
  recap_prompt: string;
  default_system_prompt: string;
  default_recap_prompt: string;
  use_player_log: boolean;
  use_gm_events: boolean;
  use_crew_notes: boolean;
  use_shared_notes: boolean;
}

/** A null prompt restores the default */
export type RecapSettingsUpdate = Patch<
  Omit<RecapSettings, 'has_key' | 'default_system_prompt' | 'default_recap_prompt'> & { api_key: string }
>;

/** What a draft would send, and where to */
export interface RecapPreview {
  address: string;
  model: string;
  messages: { role: string; content: string }[];
}

/** A request that was made to the AI model */
export interface RecapRequest {
  id: string;
  /** Null for a connection test */
  ship_id: string | null;
  session_id: string | null;
  ship_name: string | null;
  session_number: number | null;
  requested_by: string | null;
  address: string;
  model: string;
  sent: RecapPreview['messages'];
  received: string | null;
  error: string | null;
  created_at: string;
  finished_at: string | null;
}
