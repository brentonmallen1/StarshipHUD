import { useState, type FormEvent } from 'react';
import { useUpdateSession } from '../../hooks/useMutations';
import type { GameSession } from '../../types';
import { ModalFrame } from '../ui/ModalFrame';
import './ShipEditModal.css';

/** Names a session, or takes its name away. */
export function SessionTitleModal({ session, onClose }: { session: GameSession; onClose: () => void }) {
  const [title, setTitle] = useState(session.title ?? '');
  const update = useUpdateSession();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    update.mutate({ id: session.id, data: { title: title.trim() || null } }, { onSuccess: onClose });
  };
  return (
    <ModalFrame label={`Rename session ${session.number}`} className="modal-content modal-small" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="modal-header">
          <h2>Rename session {session.number}</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">&times;</button>
        </div>
        <div className="modal-body">
          <div className="form-field">
            <label htmlFor="session-title">Title (optional)</label>
            <input id="session-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} autoFocus />
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={update.isPending}>Save</button>
        </div>
      </form>
    </ModalFrame>
  );
}
