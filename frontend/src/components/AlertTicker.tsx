import { useSystemStates, useAlertEvents } from '../hooks/useShipData';
import { useAcknowledgeAlert } from '../hooks/useMutations';
import { getEffectiveStatus, getStatusLabel, STATUS_META } from '../utils/status';
import { sentAt } from '../utils/time';
import type { SystemState, ShipEvent } from '../types';
import './AlertTicker.css';

interface AlertData {
  ship_wide?: boolean;
  acknowledged?: boolean;
  category?: string;
  location?: string;
}

type TickerItem =
  | { type: 'system'; data: SystemState }
  | { type: 'event'; data: ShipEvent };

interface AlertTickerProps {
  isExpanded: boolean;
  onToggle: () => void;
}

export function AlertTicker({ isExpanded, onToggle }: AlertTickerProps) {
  const { data: systems } = useSystemStates();
  const { data: events } = useAlertEvents();
  const acknowledgeAlert = useAcknowledgeAlert();

  // Systems that are compromised or worse, by themselves or because of a parent.
  // Worst first; between equals the cause comes before what it drags down.
  const systemAlerts = (systems ?? [])
    .filter((s) => STATUS_META[getEffectiveStatus(s)].severity <= STATUS_META.compromised.severity)
    .sort(
      (a, b) =>
        STATUS_META[getEffectiveStatus(a)].severity - STATUS_META[getEffectiveStatus(b)].severity ||
        Number(!!a.limiting_parent) - Number(!!b.limiting_parent)
    );

  // Filter to ship-wide alerts that are not acknowledged
  const shipWideAlerts = events?.filter((e) => {
    if (e.type !== 'alert' || !e.transmitted) return false;
    const data = e.data as AlertData;
    return data.ship_wide === true && !data.acknowledged;
  }) ?? [];

  // Combine both types of alerts, with ship-wide alerts first
  const allItems: TickerItem[] = [
    ...shipWideAlerts.map((e): TickerItem => ({ type: 'event', data: e })),
    ...systemAlerts.map((s): TickerItem => ({ type: 'system', data: s })),
  ];

  if (allItems.length === 0) {
    return null;
  }

  const handleAcknowledge = (eventId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    acknowledgeAlert.mutate(eventId);
  };

  // Helper function to get severity class
  const getItemSeverity = (item: TickerItem): 'critical' | 'warning' => {
    if (item.type === 'system') {
      const status = getEffectiveStatus(item.data);
      return status === 'destroyed' || status === 'critical' ? 'critical' : 'warning';
    } else {
      return item.data.severity === 'critical' ? 'critical' : 'warning';
    }
  };

  // Helper function to format message
  const getItemMessage = (item: TickerItem): string => {
    if (item.type === 'system') {
      const system = item.data;
      const status = getStatusLabel(getEffectiveStatus(system)).toUpperCase();
      // Its own percentage can look healthy, so name the parent that caused this
      if (system.limiting_parent) return `${system.name}: ${status} (due to ${system.limiting_parent.name})`;
      const percentage = system.max_value > 0 ? (system.value / system.max_value) * 100 : 0;
      return `${system.name}: ${status} (${Math.round(percentage)}%)`;
    } else {
      return item.data.message;
    }
  };

  // Helper function to get timestamp
  const getItemTime = (item: TickerItem): string => {
    if (item.type === 'system') {
      return new Date(item.data.updated_at).toLocaleTimeString();
    } else {
      return new Date(sentAt(item.data)).toLocaleTimeString();
    }
  };

  // Helper function to get item ID
  const getItemId = (item: TickerItem): string => {
    return item.data.id;
  };

  // Determine worst severity across all items
  const hasCritical = allItems.some((item) => getItemSeverity(item) === 'critical');
  const worstSeverity = hasCritical ? 'critical' : 'warning';
  const headline = allItems.find((item) => getItemSeverity(item) === worstSeverity) ?? allItems[0];

  return (
    <div className={`alert-ticker ${isExpanded ? 'expanded' : 'collapsed'}`}>
      {/* Always in the strip: the worst alert, and how many more there are */}
      <button
        className="alert-ticker-header"
        onClick={onToggle}
        title={isExpanded ? 'Collapse alerts' : 'Expand to see all alerts'}
        aria-expanded={isExpanded}
      >
        <div className={`alert-ticker-summary alert-${worstSeverity}`}>
          <span className="alert-ticker-icon">
            {worstSeverity === 'critical' ? '⚠' : '●'}
          </span>
          <span className="alert-ticker-headline">{getItemMessage(headline)}</span>
          {allItems.length > 1 && <span className="alert-ticker-count">+{allItems.length - 1}</span>}
        </div>
        <span className="alert-ticker-toggle" aria-hidden="true">▼</span>
      </button>

      {/* Drops down over the console */}
      {isExpanded && (
        <div className="alert-ticker-list">
          {allItems.map((item) => {
            const severity = getItemSeverity(item);
            return (
              <div key={getItemId(item)} className={`alert-ticker-item alert-${severity} ${item.type === 'event' ? 'ship-wide' : ''}`}>
                <span className="alert-ticker-icon">
                  {item.type === 'event' ? '!!' : (severity === 'critical' ? '⚠' : '●')}
                </span>
                <span className="alert-ticker-message">{getItemMessage(item)}</span>
                <span className="alert-ticker-time">{getItemTime(item)}</span>
                {item.type === 'event' && (
                  <button
                    className="alert-ticker-ack"
                    onClick={(e) => handleAcknowledge(item.data.id, e)}
                    disabled={acknowledgeAlert.isPending}
                    title="Acknowledge"
                  >
                    ACK
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
