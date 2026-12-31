import type { RecapPreview } from '../../types';
import { ModalFrame } from '../ui/ModalFrame';
import './ShipEditModal.css';
import './RecapExchangeModal.css';

interface RecapExchangeModalProps extends RecapPreview {
  title: string;
  received?: string | null;
  error?: string | null;
  onClose: () => void;
}

const SPEAKERS: Record<string, string> = { system: 'Style and rules', user: 'Request and notes' };

/** Exactly what goes to the AI model or went there, and what came back. */
export function RecapExchangeModal({ title, address, model, messages, received, error, onClose }: RecapExchangeModalProps) {
  return (
    <ModalFrame label={title} className="modal-content recap-exchange" onClose={onClose}>
      <div className="modal-header">
        <h2>{title}</h2>
        <button type="button" className="modal-close" onClick={onClose} aria-label="Close">&times;</button>
      </div>
      <div className="modal-body">
        <dl className="recap-exchange__facts">
          <div><dt>Server</dt><dd>{address}</dd></div>
          <div><dt>Model</dt><dd>{model}</dd></div>
        </dl>
        {messages.map((message, i) => (
          <section key={i}>
            <h3>Sent: {SPEAKERS[message.role] ?? message.role}</h3>
            <pre>{message.content}</pre>
          </section>
        ))}
        {received && (
          <section>
            <h3>Received</h3>
            <pre>{received}</pre>
          </section>
        )}
        {error && (
          <section>
            <h3>Error</h3>
            <pre className="recap-exchange__error">{error}</pre>
          </section>
        )}
      </div>
    </ModalFrame>
  );
}
