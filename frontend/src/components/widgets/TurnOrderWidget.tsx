import { Suspense, useState } from 'react';
import { createPortal } from 'react-dom';
import { useIsGM } from '../../contexts/RoleContext';
import { useTurnControls } from '../../hooks/useMutations';
import { useTurnOrder } from '../../hooks/useShipData';
import type { TurnEntry, TurnOrder } from '../../types';
import { turnsFromNow } from '../../utils/turnOrder';
import { SideMark } from '../shared/SideMark';
import { TurnSortable, useTurnRow } from '../shared/TurnSortable';
import { RowActions } from '../ui/RowActions';
import { TurnAddModal } from './lazyAdminModals';
import { PagedList } from './PagedList';
import { WidgetState } from './WidgetState';
import './TurnOrderWidget.css';

export function TurnOrderWidget() {
  const isGM = useIsGM();
  const { data: order, error } = useTurnOrder({ visibleOnly: !isGM });
  if (!order) {
    return (
      <div className="turn-order">
        <div className="hud-header turn-order__header"><h3 className="hud-title turn-order__title">Turn order</h3></div>
        {error ? <WidgetState kind="error" message="Turn order unavailable" /> : <WidgetState kind="loading" />}
      </div>
    );
  }
  return isGM ? <GMTurnOrder order={order} /> : <PlayerTurnOrder order={order} />;
}

function PlayerTurnOrder({ order }: { order: TurnOrder }) {
  const { entries } = order;
  const { now, ahead } = turnsFromNow(order);
  return (
    <div className="turn-order">
      <div className="hud-header turn-order__header">
        <h3 className="hud-title turn-order__title">Turn order</h3>
        {order.active && <span className="hud-count turn-order__round">Round {order.round}</span>}
      </div>
      {!order.active ? <WidgetState kind="empty" message="Not active" /> : (
        <>
          <div className="turn-order__acting" aria-live="polite">
            <span className="turn-order__label">Acting now</span>
            <strong>{now?.name ?? 'Stand by'}</strong>
          </div>
          <PagedList className="turn-order__list" follow={entries.indexOf(now ?? ahead[0])}>
            {entries.map((entry) => (
              <div key={entry.id} className={rowClass(entry, now)}>
                <SideMark side={entry.side} />
                <span className="turn-order__name">{entry.name}</span>
                {entry === now && <span className="turn-order__tag">Now</span>}
                {entry === ahead[0] && <span className="turn-order__tag">Next</span>}
              </div>
            ))}
          </PagedList>
        </>
      )}
    </div>
  );
}

const rowClass = (entry: TurnEntry, now: TurnEntry | null) =>
  `hud-row hud-row--state turn-order__row ${entry === now ? 'turn-order__row--now' : entry.acted ? 'turn-order__row--done' : ''}`;

function GMTurnOrder({ order }: { order: TurnOrder }) {
  const controls = useTurnControls(order);
  const [adding, setAdding] = useState(false);
  const { active, entries } = order;
  const now = active ? turnsFromNow(order).now : null;
  return (
    <div className="turn-order">
      <div className="hud-header turn-order__header">
        <h3 className="hud-title turn-order__title">Turn order</h3>
        {active && <span className="hud-count turn-order__round">Round {order.round}</span>}
        {entries.length > 0 && (
          <div className="turn-order__mode">
            {active && (
              <button type="button" className="hud-action turn-order__button" onClick={controls.restart}>
                Start over
              </button>
            )}
            <button
              type="button"
              className="hud-action turn-order__button turn-order__button--accent"
              onClick={() => controls.setActive(!active)}
              disabled={controls.isPending}
              aria-label={`${active ? 'Deactivate' : 'Activate'} turn mode`}
            >
              {active ? 'Deactivate' : 'Activate'}<span className="turn-order__long">&nbsp;turn mode</span>
            </button>
          </div>
        )}
      </div>

      {entries.length === 0 ? <WidgetState kind="empty" message="Nobody is in the turn order" /> : (
        <TurnSortable entries={entries} onMove={controls.move}>
          <PagedList className="turn-order__list" follow={now ? entries.indexOf(now) : -1}>
            {entries.map((entry, index) => (
              <GMRow
                key={entry.id}
                entry={entry}
                index={index}
                last={index === entries.length - 1}
                now={now}
                controls={controls}
              />
            ))}
          </PagedList>
        </TurnSortable>
      )}

      <div className="turn-order__footer">
        <button
          type="button"
          className="hud-action turn-order__button"
          onClick={() => setAdding(true)}
          aria-label="Add to the turn order"
          title="Add to the turn order"
        >
          +
        </button>
        {active && entries.length > 0 && (
          <>
            <button
              type="button"
              className="hud-action turn-order__button"
              onClick={() => controls.step('previous')}
              disabled={controls.isPending}
              aria-label="Previous turn"
              title="Previous turn"
            >
              ◀
            </button>
            <button
              type="button"
              className="hud-action turn-order__button turn-order__button--next"
              onClick={() => controls.step('next')}
              disabled={controls.isPending}
            >
              Next turn ▶
            </button>
          </>
        )}
      </div>

      {/* On the page itself, because a console that is scaled down would scale the dialog too */}
      {adding && createPortal(
        <Suspense fallback={null}>
          <TurnAddModal present={entries} onAdd={controls.add} onClose={() => setAdding(false)} />
        </Suspense>,
        document.body,
      )}
    </div>
  );
}

interface GMRowProps {
  entry: TurnEntry;
  index: number;
  last: boolean;
  now: TurnEntry | null;
  controls: ReturnType<typeof useTurnControls>;
}

function GMRow({ entry, index, last, now, controls }: GMRowProps) {
  const { row, handle } = useTurnRow(entry);
  const visibility = entry.hidden ? `Show ${entry.name} to players` : `Hide ${entry.name} from players`;
  return (
    <div {...row} className={now ? rowClass(entry, now) : 'hud-row hud-row--state turn-order__row'}>
      {handle}
      <SideMark side={entry.side} />
      <span className="turn-order__name">{entry.name}</span>
      {entry === now && <span className="hud-chip turn-order__now">Now</span>}
      <RowActions
        name={entry.name}
        menu={[
          { label: 'Move up', onSelect: () => controls.move(index, index - 1), disabled: index === 0 },
          { label: 'Move down', onSelect: () => controls.move(index, index + 1), disabled: last },
          { label: 'Remove', danger: true, confirm: true, onSelect: () => controls.remove(entry) },
        ]}
      >
        <button
          type="button"
          className={`turn-order__eye ${entry.hidden ? 'turn-order__eye--hidden' : ''}`}
          onClick={() => controls.setHidden(entry, !entry.hidden)}
          aria-label={visibility}
          title={visibility}
        >
          <svg width="20" height="16" viewBox="0 0 20 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M1 8 C5 2 15 2 19 8 C15 14 5 14 1 8 Z" />
            <circle cx="10" cy="8" r="2.6" />
            {entry.hidden && <path d="M3 15 L17 1" />}
          </svg>
        </button>
      </RowActions>
    </div>
  );
}
