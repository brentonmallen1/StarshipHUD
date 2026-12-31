import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { RecapExchangeModal } from '../../components/admin/RecapExchangeModal';
import { SessionTitleModal } from '../../components/admin/SessionTitleModal';
import { ModalFrame } from '../../components/ui/ModalFrame';
import { RowActions } from '../../components/ui/RowActions';
import { PagedList } from '../../components/widgets/PagedList';
import { useIsAdmin } from '../../contexts/AuthContext';
import { useCurrentShipId } from '../../contexts/ShipContext';
import {
  useDeleteSession,
  useDraftRecap,
  useShareRecap,
  useUnshareRecap,
  useUpdateSession,
} from '../../hooks/useMutations';
import { useDraftPreview, useGameSessions, useRecapRequests, useSessionEvents } from '../../hooks/useShipData';
import { isApiError } from '../../services/api';
import type { GameSession } from '../../types';
import { sessionName } from '../../utils/recap';
import { formatClock, formatDay } from '../../utils/time';
import { RecapBadge } from './AdminSessions';
import '../../components/admin/ShipEditModal.css';
import './Admin.css';
import './AdminSessions.css';

/** Unsaved text, kept in this tab so that a look at another page doesn't lose it. Null when there is none. */
function useUnsavedText(sessionId: string) {
  const key = `recap-text:${sessionId}`;
  const [text, setText] = useState(() => sessionStorage.getItem(key));
  useEffect(() => {
    if (text === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, text);
  }, [key, text]);
  return [text, setText] as const;
}

export function AdminSessionRecap() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const shipId = useCurrentShipId();
  const { data: sessions, isLoading } = useGameSessions();
  const session = sessions?.find((s) => s.id === sessionId);
  if (isLoading) return <div className="admin-loading">Loading session...</div>;
  if (!session) {
    return (
      <div className="admin-empty-state">
        This session doesn't exist. <Link to={`/${shipId}/admin/sessions`}>All sessions</Link>
      </div>
    );
  }
  return <RecapEditor key={session.id} session={session} />;
}

function RecapEditor({ session }: { session: GameSession }) {
  const navigate = useNavigate();
  const isAdmin = useIsAdmin();
  const [unsaved, setUnsaved] = useUnsavedText(session.id);
  const [open, setOpen] = useState<'rename' | 'replace' | 'sent' | 'preview' | null>(null);
  const { data: events } = useSessionEvents(session.id);
  const { data: preview, error: previewError } = useDraftPreview(session.id);
  const { data: requests } = useRecapRequests({ shipId: session.ship_id, sessionId: session.id });
  const update = useUpdateSession();
  const share = useShareRecap();
  const unshare = useUnshareRecap();
  const draft = useDraftRecap();
  const remove = useDeleteSession();

  const text = unsaved ?? session.recap;
  const changed = text !== session.recap;
  const busy = update.isPending || share.isPending || draft.isPending;
  const sessionsPage = `/${session.ship_id}/admin/sessions`;
  const lastRequest = requests?.[0];
  const drafted = requests?.find((request) => request.received);

  const save = async () => {
    await update.mutateAsync({ id: session.id, data: { recap: text } });
    // Unless the GM typed on while it was being saved
    setUnsaved((now) => (now === text ? null : now));
  };
  // MutationErrorToasts says what went wrong, and the text stays unsaved
  const handleSave = () => save().catch(() => {});
  const handleShare = async () => {
    try {
      if (changed) await save();
      await share.mutateAsync(session.id);
    } catch {
      // As above
    }
  };
  const handleDraft = () => {
    setOpen(null);
    draft.mutate(session.id, { onSuccess: (request) => setUnsaved(request.received) });
  };
  const handleDelete = async () => {
    await remove.mutateAsync(session.id);
    setUnsaved(null);
    navigate(sessionsPage);
  };

  return (
    <div className="admin-page">
      <div className="admin-header-row">
        <h2 className="admin-page-title">{sessionName(session)}</h2>
        <div className="recap-editor__title-actions">
          {changed && <span className="status-badge status-degraded">Not saved</span>}
          {(session.recap || !changed) && <RecapBadge session={session} />}
          <RowActions
            name={sessionName(session)}
            menu={[
              changed && { label: 'Discard changes', onSelect: () => setUnsaved(null), disabled: busy },
              { label: 'Rename', onSelect: () => setOpen('rename') },
              !!preview && { label: 'Preview AI request', onSelect: () => setOpen('preview') },
              !!session.shared_at && { label: 'Hide from players', onSelect: () => unshare.mutate(session.id) },
              { label: 'Delete', danger: true, confirm: true, onSelect: handleDelete },
            ]}
          >
            <button type="button" className="btn btn-small" onClick={handleSave} disabled={!changed || busy}>
              Save
            </button>
            {!session.shared_at && (
              <button
                type="button"
                className="btn btn-small btn-primary"
                onClick={handleShare}
                disabled={!text.trim() || !session.ended_at || busy}
              >
                Share with players
              </button>
            )}
          </RowActions>
        </div>
      </div>

      <div className="recap-editor">
        <section className="recap-editor__box">
          <div className="recap-editor__head">
            <h3>Ship log</h3>
            {events && <span>{events.length} entries</span>}
          </div>
          <PagedList>
            {events?.map((event) => (
              <div key={event.id} className="recap-editor__entry">
                <span className="recap-editor__time">{formatClock(event.created_at)}</span>
                <span>{event.message}</span>
                {event.transmitted ? (
                  <span className="status-badge status-badge--note">Seen</span>
                ) : (
                  <span className="status-badge status-degraded">GM only</span>
                )}
              </div>
            ))}
          </PagedList>
        </section>

        <section className="recap-editor__box">
          <div className="recap-editor__head">
            <label htmlFor="recap-text">Recap</label>
            {preview && (
              <button
                type="button"
                className="btn btn-small"
                onClick={() => (text.trim() ? setOpen('replace') : handleDraft())}
                disabled={busy}
              >
                {draft.isPending ? 'Drafting...' : 'Draft it for me'}
              </button>
            )}
            {isAdmin && isApiError(previewError, 409) && (
              <Link className="btn btn-small" to={`/${session.ship_id}/admin/recap-settings`}>
                Set up AI drafts
              </Link>
            )}
          </div>
          <textarea
            id="recap-text"
            value={text}
            onChange={(e) => setUnsaved(e.target.value)}
            readOnly={draft.isPending}
            placeholder="Last time on..."
          />
          {lastRequest && (
            <div className="recap-editor__foot">
              <span>
                {drafted &&
                  `Drafted ${formatDay(drafted.created_at)}, ${formatClock(drafted.created_at)}${text === drafted.received ? '' : ', then edited'}`}
              </span>
              <button type="button" className="btn btn-small" onClick={() => setOpen('sent')}>
                See what was sent
              </button>
            </div>
          )}
        </section>
      </div>

      {open === 'rename' && <SessionTitleModal session={session} onClose={() => setOpen(null)} />}
      {open === 'preview' && preview && (
        <RecapExchangeModal title="What a draft would send" {...preview} onClose={() => setOpen(null)} />
      )}
      {open === 'sent' && lastRequest && (
        <RecapExchangeModal
          title={`Sent ${formatDay(lastRequest.created_at)}, ${formatClock(lastRequest.created_at)}`}
          {...lastRequest}
          messages={lastRequest.sent}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'replace' && (
        <ModalFrame label="Replace the recap?" className="modal-content modal-small" onClose={() => setOpen(null)}>
          <div className="modal-header">
            <h2>Replace the recap?</h2>
          </div>
          <div className="modal-body">The draft takes the place of the text that is there now. Nothing is saved until you press Save.</div>
          <div className="modal-footer">
            <button type="button" className="btn" onClick={() => setOpen(null)}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={handleDraft}>Draft it</button>
          </div>
        </ModalFrame>
      )}
    </div>
  );
}
