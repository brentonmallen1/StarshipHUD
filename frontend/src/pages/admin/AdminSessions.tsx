import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { SessionTitleModal } from '../../components/admin/SessionTitleModal';
import { ModalFrame } from '../../components/ui/ModalFrame';
import { RowActions } from '../../components/ui/RowActions';
import { useCurrentShipId } from '../../contexts/ShipContext';
import { useDeleteSession, useEndSession, useStartSession } from '../../hooks/useMutations';
import { useGameSessions, useSessionEvents } from '../../hooks/useShipData';
import type { GameSession } from '../../types';
import { sessionName } from '../../utils/recap';
import { formatClock, formatDay, formatLength } from '../../utils/time';
import '../../components/admin/ShipEditModal.css';
import './Admin.css';
import './AdminSessions.css';

const secondsBetween = (from: string, to: string | number) => (new Date(to).getTime() - new Date(from).getTime()) / 1000;

export function RecapBadge({ session }: { session: GameSession }) {
  if (session.shared_at) return <span className="status-badge status-operational">Shared with players</span>;
  if (session.recap) return <span className="status-badge status-degraded">Draft</span>;
  return <span className="status-badge status-badge--note">None</span>;
}

function StartSession({ shipId }: { shipId: string }) {
  const [title, setTitle] = useState('');
  const start = useStartSession();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    start.mutate({ shipId, title: title.trim() || null });
  };
  return (
    <form className="session-strip" onSubmit={submit}>
      <div className="form-field session-strip__title">
        <label htmlFor="new-session-title">New session, title (optional)</label>
        <input id="new-session-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} />
      </div>
      <button type="submit" className="btn btn-primary" disabled={start.isPending}>
        Start session
      </button>
    </form>
  );
}

function RunningSession({ session, menu, onEnd }: {
  session: GameSession;
  menu: Parameters<typeof RowActions>[0]['menu'];
  onEnd: () => void;
}) {
  const { data: events } = useSessionEvents(session.id);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(interval);
  }, []);
  return (
    <div className="session-strip session-strip--running">
      <dl className="session-strip__facts">
        <div>
          <dt>Session {session.number}, running</dt>
          <dd>{session.title ?? 'No title'}</dd>
        </div>
        <div>
          <dt>Started</dt>
          <dd>{formatClock(session.started_at)}</dd>
        </div>
        <div>
          <dt>Length</dt>
          <dd>{formatLength(secondsBetween(session.started_at, now))}</dd>
        </div>
        <div>
          <dt>Log entries</dt>
          <dd>{events?.length ?? '—'}</dd>
        </div>
      </dl>
      <RowActions name={sessionName(session)} menu={menu}>
        <button type="button" className="btn btn-small btn-primary" onClick={onEnd}>
          End session
        </button>
      </RowActions>
    </div>
  );
}

export function AdminSessions() {
  const shipId = useCurrentShipId();
  const navigate = useNavigate();
  const { data: sessions, isLoading, error } = useGameSessions();
  const [renaming, setRenaming] = useState<GameSession | null>(null);
  const [ending, setEnding] = useState<GameSession | null>(null);
  const endSession = useEndSession();
  const deleteSession = useDeleteSession();

  const running = sessions?.find((s) => !s.ended_at);
  const ended = sessions?.filter((s) => s.ended_at) ?? [];
  const open = (session: GameSession) => navigate(`/${shipId}/admin/sessions/${session.id}`);
  const menuFor = (session: GameSession) => [
    { label: 'Rename', onSelect: () => setRenaming(session) },
    { label: 'Delete', danger: true, confirm: true as const, onSelect: () => deleteSession.mutateAsync(session.id) },
  ];

  return (
    <div className="admin-page">
      <div className="admin-header-row">
        <h2 className="admin-page-title">Sessions</h2>
      </div>
      {isLoading && <div className="admin-loading">Loading sessions...</div>}
      {error && !sessions && <div className="admin-empty-state">The sessions could not be loaded.</div>}
      {sessions && (
        <>
          {running ? (
            <RunningSession key={running.id} session={running} menu={menuFor(running)} onEnd={() => setEnding(running)} />
          ) : (
            <StartSession shipId={shipId!} />
          )}
          {ended.length === 0 ? (
            <div className="admin-empty-state">
              Start a session when you begin to play. When it has ended, write its recap here and share it with the players.
            </div>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th>No.</th>
                  <th>Title</th>
                  <th>Date</th>
                  <th>Length</th>
                  <th>Recap</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {ended.map((session) => (
                  <tr key={session.id}>
                    <td>{session.number}</td>
                    <td>{session.title ?? '—'}</td>
                    <td>{formatDay(session.started_at)}</td>
                    <td>{formatLength(secondsBetween(session.started_at, session.ended_at!))}</td>
                    <td><RecapBadge session={session} /></td>
                    <td>
                      <RowActions name={sessionName(session)} menu={menuFor(session)}>
                        <button type="button" className="btn btn-small" onClick={() => open(session)}>
                          {session.recap ? 'Edit recap' : 'Write recap'}
                        </button>
                      </RowActions>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      {renaming && <SessionTitleModal session={renaming} onClose={() => setRenaming(null)} />}
      {ending && (
        <ModalFrame label={`End session ${ending.number}?`} className="modal-content modal-small" onClose={() => setEnding(null)}>
          <div className="modal-header">
            <h2>End session {ending.number}?</h2>
          </div>
          <div className="modal-body">It can't be continued afterwards. You can write its recap next.</div>
          <div className="modal-footer">
            <button type="button" className="btn" onClick={() => setEnding(null)}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={endSession.isPending}
              onClick={() => endSession.mutate(ending.id, { onSuccess: open, onError: () => setEnding(null) })}
            >
              End session
            </button>
          </div>
        </ModalFrame>
      )}
    </div>
  );
}
