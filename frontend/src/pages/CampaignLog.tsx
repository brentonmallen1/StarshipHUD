import { useState, useSyncExternalStore } from 'react';
import { PagedList } from '../components/widgets/PagedList';
import { StatusLabel } from '../components/widgets/StatusLabel';
import { WidgetState } from '../components/widgets/WidgetState';
import { useGameSessions, useShip } from '../hooks/useShipData';
import type { SessionHighlights } from '../types';
import { campaignLog, recapRows } from '../utils/recap';
import { getStatusLabel } from '../utils/status';
import { formatDay, formatLength } from '../utils/time';
import './CampaignLog.css';

// What a row of text may hold and still fit one page, also under a long title
const ROW_LENGTH = 400;
const ROW_LENGTH_SHORT = 200;
const shortScreen = window.matchMedia('(max-height: 700px)');

function onScreenChange(notify: () => void) {
  shortScreen.addEventListener('change', notify);
  return () => shortScreen.removeEventListener('change', notify);
}

function Facts({ highlights }: { highlights: SessionHighlights }) {
  const shots = Object.values(highlights.shots_by_weapon).reduce((sum, count) => sum + count, 0);
  const { closest_call: closest, longest_red_alert: redAlert } = highlights;
  return (
    <dl className="campaign-log__facts">
      <div>
        <dt>Shots fired</dt>
        <dd>{shots}</dd>
      </div>
      <div>
        <dt>Longest red alert</dt>
        <dd>{redAlert > 0 ? formatLength(redAlert) : 'None'}</dd>
      </div>
      <div>
        <dt>Closest call</dt>
        <dd>
          {closest ? (
            <StatusLabel status={closest.status}>{`${closest.system}, ${getStatusLabel(closest.status)}`}</StatusLabel>
          ) : (
            'None'
          )}
        </dd>
      </div>
    </dl>
  );
}

/** The recaps that the GM shared, for players to read back what happened. */
export function CampaignLog() {
  const { data: ship } = useShip();
  const { data, isLoading, error } = useGameSessions();
  const isShort = useSyncExternalStore(onScreenChange, () => shortScreen.matches);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const sessions = campaignLog(data);
  // The newest until the player picks one, also when the GM takes back the one they were reading
  const session = sessions.find((s) => s.id === selectedId) ?? sessions[0];

  if (isLoading) return <WidgetState kind="loading" />;
  if (error && !data) return <WidgetState kind="error" />;
  if (!session) return <WidgetState kind="empty" message="No recaps yet" />;

  return (
    <div className="campaign-log">
      <nav className="campaign-log__sessions" aria-label="Sessions">
        <h2 className="campaign-log__label">Campaign log</h2>
        <PagedList>
          {sessions.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`campaign-log__session ${s === session ? 'campaign-log__session--selected' : ''}`}
              aria-current={s === session ? 'true' : undefined}
              onClick={() => setSelectedId(s.id)}
            >
              <span className="campaign-log__name">
                {s.number}. {s.title ?? `Session ${s.number}`}
              </span>
              <span className="campaign-log__date">{formatDay(s.started_at)}</span>
            </button>
          ))}
        </PagedList>
      </nav>
      <article className="campaign-log__recap">
        <p className="campaign-log__label">Last time on the {ship?.name}</p>
        <h1 className="campaign-log__title">{session.title ?? `Session ${session.number}`}</h1>
        <PagedList key={session.id} className="campaign-log__text">
          {recapRows(session.recap, isShort ? ROW_LENGTH_SHORT : ROW_LENGTH).map((row, i) => (
            <p key={i} className={row.endsParagraph ? 'campaign-log__paragraph-end' : undefined}>
              {row.text}
            </p>
          ))}
        </PagedList>
        {session.highlights && <Facts highlights={session.highlights} />}
      </article>
    </div>
  );
}
