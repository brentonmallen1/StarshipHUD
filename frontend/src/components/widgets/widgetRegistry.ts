import { lazy } from 'react';
import type { WidgetConfigEditorProps, WidgetInstance, WidgetTypeDefinition, WidgetTag } from '../../types';
import {
  ARC_GAUGE_DEFAULTS,
  CARGO_BAY_DEFAULTS,
  CREW_STATUS_DEFAULTS,
  DATA_TABLE_DEFAULTS,
  GIF_DISPLAY_DEFAULTS,
  HEALTH_BAR_DEFAULTS,
  NOTES_DEFAULTS,
  NUMBER_DISPLAY_DEFAULTS,
  PHASE_BARS_DEFAULTS,
  PULSE_DEFAULTS,
  QUICK_SCENARIOS_DEFAULTS,
  RADAR_PING_DEFAULTS,
  SCAN_LINE_DEFAULTS,
  SHIELD_DISPLAY_DEFAULTS,
  SHIP_LOG_DEFAULTS,
  SOUNDBOARD_DEFAULTS,
  STATUS_DISPLAY_DEFAULTS,
  TICKS_DEFAULTS,
  TITLE_DEFAULTS,
  WAVEFORM_DEFAULTS,
} from '../../types';
import type * as ConfigEditors from './config';
import { TitleWidget } from './TitleWidget';
import { HealthBarWidget } from './HealthBarWidget';
import { StatusDisplayWidget } from './StatusDisplayWidget';
import { TaskQueueWidget } from './TaskQueueWidget';
import { PostureDisplayWidget } from './PostureDisplayWidget';
import { AlertFeedWidget } from './AlertFeedWidget';
import { SpacerWidget } from './SpacerWidget';
import { DividerWidget } from './DividerWidget';

import { TransmissionConsoleWidget } from './TransmissionConsoleWidget';
import { AssetDisplayWidget } from './AssetDisplayWidget';
import { DataTableWidget } from './DataTableWidget';
import { HolomapWidget } from './HolomapWidget';
import { ShipLogWidget } from './ShipLogWidget';
import { ContactTrackerWidget } from './ContactTrackerWidget';
import { CrewStatusWidget } from './CrewStatusWidget';
import { SystemDependenciesWidget } from './SystemDependenciesWidget';
import { RadarWidget } from './RadarWidget';
import { CargoBayWidget } from './CargoBayWidget';
import { ShipOverviewWidget } from './ShipOverviewWidget';
import { SystemStatusOverviewWidget } from './SystemStatusOverviewWidget';
import { TurnOrderWidget } from './TurnOrderWidget';
import { QuickScenariosWidget } from './QuickScenariosWidget';
import { ScanLineWidget } from './ScanLineWidget';
import { WaveformWidget } from './WaveformWidget';
import { ArcGaugeWidget } from './ArcGaugeWidget';
import { GifDisplayWidget } from './GifDisplayWidget';
import { RadarPingWidget } from './RadarPingWidget';
import { PulseWidget } from './PulseWidget';
import { PhaseBarsWidget } from './PhaseBarsWidget';
import { ShieldDisplayWidget } from './ShieldDisplayWidget';
import { CountdownTimerWidget } from './CountdownTimerWidget';
import { NumberDisplayWidget } from './NumberDisplayWidget';
import { TicksWidget } from './TicksWidget';
import { SceneClocksWidget } from './SceneClocksWidget';
import { NotesWidget } from './NotesWidget';
import { SoundboardWidget } from './SoundboardWidget';

type ConfigEditorName = keyof typeof ConfigEditors;

/**
 * Lazily load a config editor from ./config. All editors share one chunk that
 * is only fetched when a GM opens the config modal. Each editor is typed with
 * its own config interface; the registry stores them under the generic props.
 */
function lazyEditor(name: ConfigEditorName): React.ComponentType<WidgetConfigEditorProps> {
  return lazy(() =>
    import('./config').then((m) => ({
      default: m[name] as React.ComponentType<WidgetConfigEditorProps>,
    })),
  );
}

/**
 * Widget Registry
 *
 * Central registry of all available widget types with their metadata.
 * Used for widget creation, validation, and rendering.
 */

/**
 * Widget category metadata for display in the widget picker
 */
export interface WidgetCategory {
  id: string;
  name: string;
  description: string;
}

export const WIDGET_CATEGORIES: WidgetCategory[] = [
  { id: 'layout', name: 'Layout & Decoration', description: 'Structural and decorative elements' },
  { id: 'display', name: 'Data Displays', description: 'Read-only system information' },
  { id: 'interactive', name: 'Interactive', description: 'User-interactive controls' },
  { id: 'specialized', name: 'Specialized', description: 'Complex feature widgets' },
  { id: 'gm', name: 'GM Tools', description: 'Game Master controls' },
];

/**
 * Widget tag metadata for display in the widget picker
 */
export const TAG_METADATA: Record<WidgetTag, { name: string; order: number }> = {
  structural: { name: 'Structural', order: 1 },
  decorative: { name: 'Decorative', order: 2 },
  gauge: { name: 'Gauges', order: 1 },
  status: { name: 'Status', order: 2 },
  media: { name: 'Media', order: 3 },
  overview: { name: 'Overview', order: 4 },
  feed: { name: 'Feeds', order: 1 },
  tracker: { name: 'Trackers', order: 2 },
  utility: { name: 'Utility', order: 3 },
  timing: { name: 'Timing', order: 1 },
  atmosphere: { name: 'Atmosphere', order: 2 },
};

export const WIDGET_TYPES: Record<string, WidgetTypeDefinition> = {
  // Layout Widgets (scaled for 24-col grid, 25px rowHeight)
  title: {
    type: 'title',
    name: 'Title',
    description: 'Panel title with optional subtitle',
    category: 'layout',
    tags: ['structural'],
    minWidth: 2,
    minHeight: 2,
    defaultWidth: 12,
    defaultHeight: 6,
    Renderer: TitleWidget,
    ConfigEditor: lazyEditor('TitleConfigEditor'),
    defaultConfig: TITLE_DEFAULTS,
  },

  spacer: {
    type: 'spacer',
    name: 'Spacer',
    description: 'Invisible spacer for layout gaps',
    category: 'layout',
    tags: ['structural'],
    minWidth: 1,
    minHeight: 2,
    defaultWidth: 4,
    defaultHeight: 6,
    Renderer: SpacerWidget,
  },

  divider: {
    type: 'divider',
    name: 'Divider',
    description: 'Visible horizontal separator line',
    category: 'layout',
    tags: ['structural'],
    minWidth: 1,
    minHeight: 2,
    defaultWidth: 24,
    defaultHeight: 4,
    Renderer: DividerWidget,
  },

  scan_line: {
    type: 'scan_line',
    name: 'Scan Line',
    description: 'Animated scan line sweep for ambient decoration',
    category: 'layout',
    tags: ['decorative'],
    minWidth: 1,
    minHeight: 2,
    defaultWidth: 24,
    defaultHeight: 8,
    Renderer: ScanLineWidget,
    ConfigEditor: lazyEditor('ScanLineConfigEditor'),
    defaultConfig: SCAN_LINE_DEFAULTS,
  },

  radar_ping: {
    type: 'radar_ping',
    name: 'Radar Ping',
    description: 'Animated radial sweep with expanding ping rings',
    category: 'layout',
    tags: ['decorative'],
    minWidth: 3,
    minHeight: 4,
    defaultWidth: 8,
    defaultHeight: 12,
    Renderer: RadarPingWidget,
    ConfigEditor: lazyEditor('RadarPingConfigEditor'),
    defaultConfig: RADAR_PING_DEFAULTS,
  },

  pulse: {
    type: 'pulse',
    name: 'Pulse',
    description: 'Expanding pulse rings from an edge or corner',
    category: 'layout',
    tags: ['decorative'],
    minWidth: 2,
    minHeight: 2,
    defaultWidth: 8,
    defaultHeight: 8,
    Renderer: PulseWidget,
    ConfigEditor: lazyEditor('PulseConfigEditor'),
    defaultConfig: PULSE_DEFAULTS,
  },

  phase_bars: {
    type: 'phase_bars',
    name: 'Phase Bars',
    description: 'Bouncing bars with phase offsets for ambient decoration',
    category: 'layout',
    tags: ['decorative'],
    minWidth: 2,
    minHeight: 2,
    defaultWidth: 8,
    defaultHeight: 6,
    Renderer: PhaseBarsWidget,
    ConfigEditor: lazyEditor('PhaseBarsConfigEditor'),
    defaultConfig: PHASE_BARS_DEFAULTS,
  },

  // Display Widgets
  status_display: {
    type: 'status_display',
    name: 'Status Display',
    description: 'Shows single system status value',
    category: 'display',
    tags: ['status'],
    minWidth: 4,
    minHeight: 3,
    defaultWidth: 6,
    defaultHeight: 6,
    Renderer: StatusDisplayWidget,
    ConfigEditor: lazyEditor('StatusDisplayConfigEditor'),
    defaultConfig: STATUS_DISPLAY_DEFAULTS,
    binding: 'system',
  },

  health_bar: {
    type: 'health_bar',
    name: 'Health Bar',
    description: 'Visual health/capacity bar for a system',
    category: 'display',
    tags: ['gauge'],
    minWidth: 3,
    minHeight: 3,
    defaultWidth: 8,
    defaultHeight: 6,
    // A bar needs a fourth row
    isCompact: ({ height, config }) => height <= 3 && config?.orientation !== 'vertical',
    Renderer: HealthBarWidget,
    ConfigEditor: lazyEditor('HealthBarConfigEditor'),
    defaultConfig: HEALTH_BAR_DEFAULTS,
    binding: 'system',
  },

  arc_gauge: {
    type: 'arc_gauge',
    name: 'Arc Gauge',
    description: 'Semicircular speedometer gauge for a single system',
    category: 'display',
    tags: ['gauge'],
    minWidth: 3,
    minHeight: 4,
    defaultWidth: 5,
    defaultHeight: 7,
    Renderer: ArcGaugeWidget,
    ConfigEditor: lazyEditor('ArcGaugeConfigEditor'),
    defaultConfig: ARC_GAUGE_DEFAULTS,
    binding: 'system',
  },

  number_display: {
    type: 'number_display',
    name: 'Number Display',
    description: 'Large numeric display for a single system value',
    category: 'display',
    tags: ['gauge'],
    minWidth: 3,
    minHeight: 4,
    defaultWidth: 4,
    defaultHeight: 5,
    Renderer: NumberDisplayWidget,
    ConfigEditor: lazyEditor('NumberDisplayConfigEditor'),
    defaultConfig: NUMBER_DISPLAY_DEFAULTS,
    binding: 'system',
  },

  waveform: {
    type: 'waveform',
    name: 'Waveform',
    description: 'Animated oscilloscope wave reflecting system health',
    category: 'display',
    tags: ['gauge'],
    minWidth: 4,
    minHeight: 2,
    defaultWidth: 24,
    defaultHeight: 3,
    Renderer: WaveformWidget,
    ConfigEditor: lazyEditor('WaveformConfigEditor'),
    defaultConfig: WAVEFORM_DEFAULTS,
    binding: 'system',
  },

  gif_display: {
    type: 'gif_display',
    name: 'GIF Display',
    description: 'Display an uploaded image or animated GIF',
    category: 'display',
    tags: ['media'],
    minWidth: 2,
    minHeight: 2,
    defaultWidth: 6,
    defaultHeight: 8,
    Renderer: GifDisplayWidget,
    ConfigEditor: lazyEditor('GifDisplayConfigEditor'),
    defaultConfig: GIF_DISPLAY_DEFAULTS,
    binding: 'optional-system',
  },

  posture_display: {
    type: 'posture_display',
    name: 'Posture & ROE',
    description: 'Interactive ship threat posture with click-to-change controls',
    category: 'interactive',
    tags: ['tracker'],
    minWidth: 4,
    minHeight: 6,
    defaultWidth: 8,
    defaultHeight: 18,
    Renderer: PostureDisplayWidget,
  },

  asset_display: {
    type: 'asset_display',
    name: 'Asset Display',
    description: 'Individual weapon, drone, or probe with ammo and stats',
    category: 'display',
    tags: ['media'],
    minWidth: 3,
    minHeight: 4,
    defaultWidth: 6,
    defaultHeight: 12,
    isCompact: ({ height }) => height <= 7,
    Renderer: AssetDisplayWidget,
    ConfigEditor: lazyEditor('AssetDisplayConfigEditor'),
    binding: 'asset',
  },

  system_dependencies: {
    type: 'system_dependencies',
    name: 'System Dependencies',
    description: 'Graph showing system dependency relationships with status cascade',
    category: 'display',
    tags: ['overview'],
    minWidth: 4,
    minHeight: 8,
    defaultWidth: 12,
    defaultHeight: 24,
    Renderer: SystemDependenciesWidget,
  },

  data_table: {
    type: 'data_table',
    name: 'Data Table',
    description: 'Tabular data display from a dataset',
    category: 'display',
    tags: ['overview'],
    minWidth: 6,
    minHeight: 4,
    defaultWidth: 12,
    defaultHeight: 24,
    // Only assets have a short list; a table needs a sixth row to be useful
    isCompact: ({ height, config }) =>
      height <= 5 && (config?.dataSource ?? DATA_TABLE_DEFAULTS.dataSource) === 'assets',
    Renderer: DataTableWidget,
    ConfigEditor: lazyEditor('DataTableConfigEditor'),
    defaultConfig: DATA_TABLE_DEFAULTS,
  },

  // Interactive Widgets
  alert_feed: {
    type: 'alert_feed',
    name: 'Alert Feed',
    description: 'Scrolling list of recent alerts and events',
    category: 'interactive',
    tags: ['feed'],
    minWidth: 4,
    minHeight: 10,
    defaultWidth: 12,
    defaultHeight: 24,
    Renderer: AlertFeedWidget,
  },

  task_queue: {
    type: 'task_queue',
    name: 'Task Queue',
    description: 'List of active tasks with claim/complete actions',
    category: 'interactive',
    tags: ['feed'],
    minWidth: 5,
    minHeight: 9,
    defaultWidth: 12,
    defaultHeight: 24,
    Renderer: TaskQueueWidget,
  },

  contact_tracker: {
    type: 'contact_tracker',
    name: 'Contact Tracker',
    description: 'Contact list with threat indicators, pinning, and expandable dossiers',
    category: 'interactive',
    tags: ['tracker'],
    minWidth: 6,
    minHeight: 11,
    defaultWidth: 10,
    defaultHeight: 24,
    Renderer: ContactTrackerWidget,
  },

  crew_status: {
    type: 'crew_status',
    name: 'Crew Status',
    description: 'Crew health and status display with conditions, for medical/command panels',
    category: 'interactive',
    tags: ['tracker'],
    minWidth: 6,
    minHeight: 10,
    defaultWidth: 10,
    defaultHeight: 24,
    Renderer: CrewStatusWidget,
    ConfigEditor: lazyEditor('CrewStatusConfigEditor'),
    defaultConfig: CREW_STATUS_DEFAULTS,
  },

  turn_order: {
    type: 'turn_order',
    name: 'Turn Order',
    description: 'Who acts now and who is next. A GM also runs the turns here',
    category: 'interactive',
    tags: ['tracker', 'timing'],
    minWidth: 8,
    minHeight: 9,
    defaultWidth: 10,
    defaultHeight: 16,
    Renderer: TurnOrderWidget,
  },

  ticks: {
    type: 'ticks',
    name: 'Ticks',
    description: 'Toggleable progress tracker with parallelogram ticks',
    category: 'interactive',
    tags: ['utility'],
    minWidth: 2,
    minHeight: 3,
    defaultWidth: 6,
    defaultHeight: 4,
    Renderer: TicksWidget,
    ConfigEditor: lazyEditor('TicksConfigEditor'),
    defaultConfig: TICKS_DEFAULTS,
  },

  transmission_console: {
    type: 'transmission_console',
    name: 'Transmission Console',
    description: 'Incoming transmissions and messages',
    category: 'interactive',
    tags: ['feed'],
    minWidth: 5,
    minHeight: 8,
    defaultWidth: 12,
    defaultHeight: 24,
    Renderer: TransmissionConsoleWidget,
  },

  notes: {
    type: 'notes',
    name: 'Notes',
    description: 'Custom notes with markdown support',
    category: 'interactive',
    tags: ['utility'],
    minWidth: 4,
    minHeight: 7,
    defaultWidth: 8,
    defaultHeight: 8,
    Renderer: NotesWidget,
    defaultConfig: NOTES_DEFAULTS,
  },

  // Specialized Widgets
  holomap: {
    type: 'holomap',
    name: 'Holomap',
    description: 'Ship deck plan with real-time markers',
    category: 'specialized',
    minWidth: 4,
    minHeight: 9,
    defaultWidth: 12,
    defaultHeight: 24,
    Renderer: HolomapWidget,
    ConfigEditor: lazyEditor('HolomapConfigEditor'),
  },

  ship_log: {
    type: 'ship_log',
    name: 'Ship Log',
    description: 'Timeline of events with filtering and search',
    category: 'specialized',
    minWidth: 5,
    minHeight: 6,
    defaultWidth: 12,
    defaultHeight: 24,
    Renderer: ShipLogWidget,
    ConfigEditor: lazyEditor('ShipLogConfigEditor'),
    defaultConfig: SHIP_LOG_DEFAULTS,
  },

  radar: {
    type: 'radar',
    name: 'Radar',
    description: 'Polar radar display with sensor contacts',
    category: 'specialized',
    minWidth: 4,
    minHeight: 8,
    defaultWidth: 12,
    defaultHeight: 24,
    Renderer: RadarWidget,
  },

  cargo_bay: {
    type: 'cargo_bay',
    name: 'Cargo Bay',
    description: 'Interactive polyomino cargo bay management',
    category: 'specialized',
    minWidth: 9,
    minHeight: 14,
    defaultWidth: 14,
    defaultHeight: 20,
    Renderer: CargoBayWidget,
    ConfigEditor: lazyEditor('CargoBayConfigEditor'),
    defaultConfig: CARGO_BAY_DEFAULTS,
  },

  // Display Widgets (new)
  ship_overview: {
    type: 'ship_overview',
    name: 'Ship Overview',
    description: 'Ship information display with optional edit capability',
    category: 'display',
    tags: ['overview'],
    minWidth: 4,
    minHeight: 10,
    defaultWidth: 12,
    defaultHeight: 14,
    Renderer: ShipOverviewWidget,
  },

  // Interactive Widgets (new)
  system_status_overview: {
    type: 'system_status_overview',
    name: 'System Status Overview',
    description: 'Interactive status summary with drill-down and bulk reset',
    category: 'interactive',
    tags: ['tracker'],
    minWidth: 6,
    minHeight: 8,
    defaultWidth: 12,
    defaultHeight: 14,
    Renderer: SystemStatusOverviewWidget,
  },

  shield_display: {
    type: 'shield_display',
    name: 'Shield Display',
    description: 'Radial arc display showing hull/shield status per quadrant',
    category: 'display',
    tags: ['overview'],
    minWidth: 4,
    minHeight: 6,
    defaultWidth: 8,
    defaultHeight: 12,
    Renderer: ShieldDisplayWidget,
    ConfigEditor: lazyEditor('ShieldDisplayConfigEditor'),
    defaultConfig: SHIELD_DISPLAY_DEFAULTS,
  },

  // GM Widgets
  quick_scenarios: {
    type: 'quick_scenarios',
    name: 'Quick Scenarios',
    description: 'Execute scenarios with one click (GM only)',
    category: 'gm',
    tags: ['atmosphere'],
    minWidth: 5,
    minHeight: 9,
    defaultWidth: 12,
    defaultHeight: 14,
    Renderer: QuickScenariosWidget,
    ConfigEditor: lazyEditor('QuickScenariosConfigEditor'),
    defaultConfig: QUICK_SCENARIOS_DEFAULTS,
  },

  scene_clocks: {
    type: 'scene_clocks',
    name: 'Scene Clocks',
    description: 'Multiple progress clocks for tracking narrative elements',
    category: 'gm',
    tags: ['timing'],
    minWidth: 3,
    minHeight: 5,
    defaultWidth: 8,
    defaultHeight: 10,
    Renderer: SceneClocksWidget,
  },

  soundboard: {
    type: 'soundboard',
    name: 'Soundboard',
    description: 'Grid of audio buttons for sound effects and ambience',
    category: 'gm',
    tags: ['atmosphere'],
    minWidth: 4,
    minHeight: 5,
    defaultWidth: 6,
    defaultHeight: 6,
    Renderer: SoundboardWidget,
    ConfigEditor: lazyEditor('SoundboardConfigEditor'),
    defaultConfig: SOUNDBOARD_DEFAULTS,
  },

  // GM Widgets - Timers
  countdown_timer: {
    type: 'countdown_timer',
    name: 'Timers',
    description: 'Countdown and stopwatch timers for GM tracking',
    category: 'gm',
    tags: ['timing'],
    minWidth: 6,
    minHeight: 6,
    defaultWidth: 8,
    defaultHeight: 6,
    Renderer: CountdownTimerWidget,
  },
};

/**
 * Get a widget type definition by type ID
 */
export function getWidgetType(type: string): WidgetTypeDefinition | undefined {
  return WIDGET_TYPES[type];
}

/**
 * Get all widget types as an array
 */
export function getAllWidgetTypes(): WidgetTypeDefinition[] {
  return Object.values(WIDGET_TYPES);
}

/**
 * Get widget types by category, sorted alphabetically by name
 */
export function getWidgetTypesByCategory(category: string): WidgetTypeDefinition[] {
  return Object.values(WIDGET_TYPES)
    .filter((w) => w.category === category)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Get all category IDs in display order
 */
export function getWidgetCategories(): string[] {
  return WIDGET_CATEGORIES.map((c) => c.id);
}

/**
 * Get category metadata by ID
 */
export function getWidgetCategoryInfo(categoryId: string): WidgetCategory | undefined {
  return WIDGET_CATEGORIES.find((c) => c.id === categoryId);
}

/**
 * Validate widget dimensions against type constraints
 */
export function validateWidgetDimensions(
  type: string,
  width: number,
  height: number
): { valid: boolean; error?: string } {
  const widgetType = getWidgetType(type);

  if (!widgetType) {
    return { valid: false, error: `Unknown widget type: ${type}` };
  }

  if (width < widgetType.minWidth) {
    return {
      valid: false,
      error: `Width ${width} is below minimum ${widgetType.minWidth}`,
    };
  }

  if (height < widgetType.minHeight) {
    return {
      valid: false,
      error: `Height ${height} is below minimum ${widgetType.minHeight}`,
    };
  }

  return { valid: true };
}

/** The widget shows one system or asset, and the GM has not chosen it yet. */
export function isUnlinked({ widget_type, bindings }: WidgetInstance): boolean {
  const binding = getWidgetType(widget_type)?.binding;
  return (binding === 'system' && !bindings?.system_state_id) || (binding === 'asset' && !bindings?.asset_id);
}
