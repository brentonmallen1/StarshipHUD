import { useState } from 'react';
import { TurnAddModal } from '../../components/admin/TurnAddModal';
import { SideMark } from '../../components/shared/SideMark';
import { TurnSortable, useTurnRow } from '../../components/shared/TurnSortable';
import { RowActions } from '../../components/ui/RowActions';
import { useTurnControls } from '../../hooks/useMutations';
import { useTurnOrder } from '../../hooks/useShipData';
import type { TurnEntry } from '../../types';
import { SIDE_LABELS, turnsFromNow } from '../../utils/turnOrder';
import './Admin.css';
import './AdminTurnOrder.css';

export function AdminTurnOrder() {
  const { data: order } = useTurnOrder({ visibleOnly: false });
  const controls = useTurnControls(order);
  const [adding, setAdding] = useState(false);

  if (!order) return <div className="admin-loading">Loading the turn order...</div>;

  const { active, entries } = order;
  const { now, ahead } = turnsFromNow(order);
  const next = ahead[0];
  const facts = [
    ['Round', active ? order.round : '-'],
    ['Now', (active && now?.name) || '-'],
    ['Next', (active && next?.name) || '-'],
  ];

  return (
    <div className="admin-page">
      <div className="admin-header-row">
        <h2 className="admin-page-title">Turn Order</h2>
        <button className="btn btn-primary" onClick={() => setAdding(true)}>+ Add</button>
      </div>

      <div className="turn-page__state">
        <dl className="turn-page__facts">
          <div>
            <dt>Turn mode</dt>
            <dd>
              <span className={active ? 'badge' : 'status-badge status-badge--note'}>{active ? 'Active' : 'Off'}</span>
            </dd>
          </div>
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {entries.length > 0 && (
          <RowActions
            name="the turn order"
            menu={[
              { label: 'Start over', onSelect: controls.restart },
              { label: 'Remove all', danger: true, confirm: true, onSelect: controls.removeAll },
            ]}
          >
            {active && (
              <>
                <button
                  className="btn"
                  onClick={() => controls.step('previous')}
                  disabled={controls.isPending}
                  aria-label="Previous turn"
                  title="Previous turn"
                >
                  ◀
                </button>
                <button className="btn btn-primary" onClick={() => controls.step('next')} disabled={controls.isPending}>
                  Next turn ▶
                </button>
              </>
            )}
            <button
              className={`btn ${active ? '' : 'btn-primary'}`}
              onClick={() => controls.setActive(!active)}
              disabled={controls.isPending}
            >
              {active ? 'Deactivate' : 'Activate'} turn mode
            </button>
          </RowActions>
        )}
      </div>

      {entries.length === 0 ? (
        <div className="admin-empty-state">
          <p>Nobody is in the turn order.</p>
          <button className="btn" onClick={() => setAdding(true)}>Add crew and contacts</button>
        </div>
      ) : (
        <div className="admin-table-container">
          <TurnSortable entries={entries} onMove={controls.move}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Name</th>
                  <th>Side</th>
                  <th>Turn</th>
                  <th>Visibility</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry, index) => (
                  <TurnRow
                    key={entry.id}
                    entry={entry}
                    index={index}
                    last={index === entries.length - 1}
                    turn={!active ? '-' : entry === now ? 'Now' : entry === next ? 'Next' : entry.acted ? 'Done' : '-'}
                    controls={controls}
                  />
                ))}
              </tbody>
            </table>
          </TurnSortable>
        </div>
      )}

      {adding && <TurnAddModal present={entries} onAdd={controls.add} onClose={() => setAdding(false)} />}
    </div>
  );
}

const TURN_BADGES: Record<string, string> = {
  Now: 'badge',
  Next: 'status-badge turn-page__next',
  Done: 'status-badge status-badge--note',
};

interface TurnRowProps {
  entry: TurnEntry;
  index: number;
  last: boolean;
  turn: string;
  controls: ReturnType<typeof useTurnControls>;
}

function TurnRow({ entry, index, last, turn, controls }: TurnRowProps) {
  const { row, handle } = useTurnRow(entry);
  return (
    <tr {...row} className={turn === 'Now' ? 'turn-page__now' : turn === 'Done' ? 'turn-page__done' : ''}>
      <td>
        <div className="turn-page__order">{handle} {index + 1}</div>
      </td>
      <td className="turn-page__name">{entry.name}</td>
      <td>
        <span className={`status-badge threat-${entry.side} turn-page__side`}>
          <SideMark side={entry.side} />
          <span aria-hidden="true">{SIDE_LABELS[entry.side]}</span>
        </span>
      </td>
      <td><span className={TURN_BADGES[turn]}>{turn}</span></td>
      <td>
        {entry.hidden
          ? <span className="status-badge status-degraded">GM</span>
          : <span className="status-badge turn-page__next">Players, GM</span>}
      </td>
      <td>
        <RowActions
          name={entry.name}
          menu={[
            { label: 'Move up', onSelect: () => controls.move(index, index - 1), disabled: index === 0 },
            { label: 'Move down', onSelect: () => controls.move(index, index + 1), disabled: last },
            { label: 'Remove', danger: true, confirm: true, onSelect: () => controls.remove(entry) },
          ]}
        >
          <button className="btn turn-page__hide" onClick={() => controls.setHidden(entry, !entry.hidden)}>
            {entry.hidden ? 'Show' : 'Hide'}
          </button>
        </RowActions>
      </td>
    </tr>
  );
}
