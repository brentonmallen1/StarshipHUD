import { useEffect, useId, useRef, useState } from 'react';
import { useShipContext } from '../../contexts/ShipContext';
import { useTurnOrder } from '../../hooks/useShipData';
import type { TurnEntry, TurnOrder } from '../../types';
import { getTurnName, saveTurnName, turnsFromNow, turnsUntil } from '../../utils/turnOrder';
import { SideMark } from '../shared/SideMark';
import './TurnTab.css';

/** What the tab has open */
export type TurnDrawer = 'bar' | 'lineup' | null;

interface TurnTabProps {
  shared: boolean;
  open: TurnDrawer;
  setOpen: (open: TurnDrawer) => void;
}

/**
 * While the GM has turn mode on: a tab on the top edge that says whose turn it is for this player.
 * It opens a bar, and the bar opens the whole lineup. Both lie over the console and never move it.
 */
export function TurnTab(props: TurnTabProps) {
  // A GM at a player console sees what players see
  const { data: order } = useTurnOrder({ visibleOnly: true });
  const { shipId } = useShipContext();
  return order?.active && shipId ? <ActiveTurnTab {...props} order={order} shipId={shipId} /> : null;
}

function ActiveTurnTab({ order, shipId, shared, open, setOpen }: TurnTabProps & { order: TurnOrder; shipId: string }) {
  const [savedName, setSavedName] = useState(() => getTurnName(shipId));
  const tabRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  const you = shared ? null : savedName;
  const turns = turnsFromNow(order);
  const { now, ahead, newRoundId } = turns;
  const until = turnsUntil(turns, you);
  const state = until === 0 ? 'now' : until === 1 ? 'deck' : 'waiting';
  const lineup = open === 'lineup';

  const choose = (name: string) => {
    const next = name === you ? null : name;
    saveTurnName(shipId, next);
    setSavedName(next);
  };

  return (
    <div
      className={`turn-tab turn-tab--${state}`}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        setOpen(null);
        tabRef.current?.focus();
      }}
    >
      <button
        ref={tabRef}
        type="button"
        className="turn-tab__tab"
        onClick={() => setOpen(open ? null : 'bar')}
        aria-expanded={!!open}
        aria-controls={open ? panelId : undefined}
      >
        <span aria-live="polite">{{ now: 'Your turn', deck: 'On deck', waiting: 'Turn order' }[state]}</span>
        <span className="turn-tab__arrow" aria-hidden="true">{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <section id={panelId} className="turn-tab__panel" aria-label="Turn order">
          <div className="turn-tab__bar">
            {/* A new key for each turn, so the names slide one place along */}
            <div key={`${order.round}-${now?.id}`} className="turn-tab__queue">
              {state === 'now' ? (
                <>
                  <span className="turn-tab__acting">Your turn</span>
                  {ahead[0] && <span className="turn-tab__next">Next: {ahead[0].name}</span>}
                </>
              ) : (
                <>
                  <span className="turn-tab__acting">
                    {now ? <><SideMark side={now.side} /><span className="turn-tab__name">{now.name}</span></> : 'Stand by'}
                  </span>
                  {ahead.slice(0, 2).map((entry) => (
                    <span
                      key={entry.id}
                      className={`turn-tab__next ${entry.id === newRoundId ? 'turn-tab__next--new-round' : ''}`}
                    >
                      <SideMark side={entry.side} />
                      <span className="turn-tab__name">{entry.name === you ? 'You' : entry.name}</span>
                    </span>
                  ))}
                </>
              )}
            </div>
            {state === 'now' && <span className="turn-tab__until">Round {order.round}</span>}
            {state === 'deck' && <span className="turn-tab__until">On deck</span>}
            {state === 'waiting' && until !== null && <span className="turn-tab__until">You: in {until}</span>}
            {!shared && until === null && order.entries.length > 0 && !lineup && (
              <button type="button" className="turn-tab__who" onClick={() => setOpen('lineup')}>Who are you?</button>
            )}
            <button
              type="button"
              className="turn-tab__more"
              onClick={() => setOpen(lineup ? 'bar' : 'lineup')}
              aria-label={lineup ? 'Hide the lineup' : 'Show the lineup'}
              aria-expanded={lineup}
            >
              {lineup ? '▲' : '▼'}
            </button>
          </div>
          {lineup && (
            <Lineup order={order} now={now} next={ahead[0]} you={you} asking={until === null} onChoose={shared ? null : choose} />
          )}
        </section>
      )}
    </div>
  );
}

const ROW_HEIGHT = 42;

/** As many rows as the screen has room for, because a player's screen never scrolls */
function lineupSize() {
  const narrow = window.innerWidth <= 700;
  const room = Math.floor((window.innerHeight - 180) / ROW_HEIGHT);
  return { rows: Math.max(2, Math.min(narrow ? 10 : 5, room)), columns: narrow ? 1 : 3 };
}

interface LineupProps {
  order: TurnOrder;
  now: TurnEntry | null;
  next: TurnEntry | undefined;
  you: string | null;
  asking: boolean;
  /** Null on a screen that belongs to no one */
  onChoose: ((name: string) => void) | null;
}

function Lineup({ order, now, next, you, asking, onChoose }: LineupProps) {
  const { entries, round, current_id } = order;
  const [{ rows, columns }, setSize] = useState(lineupSize);
  useEffect(() => {
    const resize = () => setSize(lineupSize());
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  const size = rows * columns;
  const pages = Math.max(1, Math.ceil(entries.length / size));
  // It follows the turn. A page that someone turned to stays until the next turn
  const turn = `${round}-${current_id}`;
  const [turned, setTurned] = useState({ page: 0, turn: '' });
  const acting = Math.max(0, entries.findIndex((entry) => entry === (now ?? next)));
  const page = Math.min(turned.turn === turn ? turned.page : Math.floor(acting / size), pages - 1);
  const turnTo = (step: number) => setTurned({ page: (page + step + pages) % pages, turn });

  return (
    <div className="turn-tab__lineup">
      <div className="turn-tab__heading">
        <span>Round {round}</span>
        {onChoose && asking && <span className="turn-tab__ask"><span className="turn-tab__question">Who are you? </span>Tap your name</span>}
        {pages > 1 && (
          <span className="turn-tab__pages">
            <button type="button" onClick={() => turnTo(-1)} aria-label="Previous page">◀</button>
            {page + 1} / {pages}
            <button type="button" onClick={() => turnTo(1)} aria-label="Next page">▶</button>
          </span>
        )}
      </div>
      <ol className="turn-tab__entries" style={{ gridTemplateRows: `repeat(${Math.min(rows, entries.length)}, auto)` }}>
        {entries.slice(page * size, (page + 1) * size).map((entry, index) => {
          const isYou = entry.name === you;
          const tags = [isYou && 'You', entry === now ? 'Now' : entry === next ? 'Next' : entry.acted && 'Done'];
          const row = (
            <>
              <span className="turn-tab__number">{page * size + index + 1}</span>
              <SideMark side={entry.side} />
              <span className="turn-tab__name">{entry.name}</span>
              <span className="turn-tab__tags">{tags.filter(Boolean).join(' · ')}</span>
            </>
          );
          const className = [
            'turn-tab__entry',
            entry === now && 'turn-tab__entry--now',
            entry.acted && 'turn-tab__entry--done',
            isYou && 'turn-tab__entry--you',
          ].filter(Boolean).join(' ');
          return (
            <li key={entry.id}>
              {onChoose ? (
                <button type="button" className={className} aria-pressed={isYou} onClick={() => onChoose(entry.name)}>
                  {row}
                </button>
              ) : <div className={className}>{row}</div>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
