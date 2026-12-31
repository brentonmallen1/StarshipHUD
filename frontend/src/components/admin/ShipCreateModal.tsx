import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { shipsApi } from '../../services/api';
import { useStarters } from '../../hooks/useShipData';
import { ModalFrame } from '../ui/ModalFrame';
import { ShipImportModal } from './ShipImportModal';
import type { Ship, ShipCreate, Starter, StarterInfo } from '../../types';
import './ShipCreateModal.css';

interface ShipCreateModalProps {
  onClose: () => void;
  onCreated: (ship: Ship) => void;
  onImported?: () => void;
}

const FIELDS = [
  { key: 'name', label: 'Ship name' },
  { key: 'ship_class', label: 'Class' },
  { key: 'registry', label: 'Registry' },
] as const;

type Field = (typeof FIELDS)[number]['key'];

/** Which ship to start from: a starter, a blank one, or an exported ship. */
export function ShipCreateModal({ onClose, onCreated, onImported }: ShipCreateModalProps) {
  const queryClient = useQueryClient();
  const { data: starters = [], error: startersError, isPending } = useStarters();
  const [choice, setChoice] = useState<Starter | null>('explorer');
  // Only what the GM typed: the other fields follow the chosen ship
  const [typed, setTyped] = useState<Partial<Record<Field, string>>>({});
  const [isImporting, setIsImporting] = useState(false);

  const chosen = starters.find((starter) => starter.id === choice);
  const valueOf = (field: Field) => typed[field] ?? chosen?.[field] ?? '';

  const createMutation = useMutation({
    meta: { errorShownInline: true },
    mutationFn: (data: ShipCreate) => shipsApi.create(data),
    onSuccess: (ship) => {
      queryClient.invalidateQueries({ queryKey: ['ships'] });
      queryClient.invalidateQueries({ queryKey: ['my-ships'] });
      onCreated(ship);
    },
  });

  // The dialog focuses its first field when it opens, so the cards must be there by then
  if (isPending) return null;
  if (isImporting) return <ShipImportModal onClose={onClose} onImported={onImported} />;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    createMutation.mutate({
      name: valueOf('name').trim(),
      ship_class: valueOf('ship_class').trim() || null,
      registry: valueOf('registry').trim() || null,
      starter: choice,
    });
  };

  const error = createMutation.error ?? startersError;

  return (
    <ModalFrame label="New ship" className="modal-content ship-create-modal" onClose={onClose}>
      <div className="modal-header">
        <h2>New ship</h2>
        <button className="modal-close" onClick={onClose} aria-label="Close">
          &times;
        </button>
      </div>

      <form onSubmit={handleSubmit}>
        <div className="modal-body">
          <fieldset className="starter-choice">
            <legend className="sr-only">Start from</legend>
            {starters.map((starter) => (
              <StarterCard
                key={starter.id}
                starter={starter}
                isChosen={choice === starter.id}
                onChoose={() => setChoice(starter.id)}
              />
            ))}
            <StarterCard isChosen={choice === null} onChoose={() => setChoice(null)} />
          </fieldset>

          <div className="ship-create-modal__fields">
            {FIELDS.map(({ key, label }) => (
              <div key={key} className="form-group">
                <label htmlFor={`ship-${key}`}>{label}</label>
                <input
                  id={`ship-${key}`}
                  type="text"
                  value={valueOf(key)}
                  onChange={(e) => setTyped({ ...typed, [key]: e.target.value })}
                  required={key === 'name'}
                />
              </div>
            ))}
          </div>

          {error && <div className="form-error">{error.message}</div>}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn ship-create-modal__import" onClick={() => setIsImporting(true)}>
            Import a ship
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!valueOf('name').trim() || createMutation.isPending}
          >
            {createMutation.isPending ? 'Creating...' : 'Create ship'}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

interface StarterCardProps {
  /** Left out for the blank ship */
  starter?: StarterInfo;
  isChosen: boolean;
  onChoose: () => void;
}

function StarterCard({ starter, isChosen, onChoose }: StarterCardProps) {
  return (
    <label className="starter-card">
      <input type="radio" name="starter" className="sr-only" checked={isChosen} onChange={onChoose} />
      <span className="starter-card__decks">
        {starter ? starter.decks.map((deck, i) => <img key={i} src={deck} alt="" />) : 'No deck plan'}
      </span>
      <span className="starter-card__title">
        <span className="starter-card__name">{starter?.ship_class ?? 'Blank ship'}</span>
        <span className="starter-card__count">{starter ? `${starter.decks.length} decks` : 'No decks'}</span>
      </span>
      <span className="starter-card__text">
        {starter?.description ?? 'Nothing on it. You build every console.'}
      </span>
      {starter && (
        <span className="starter-card__consoles">
          {starter.consoles.map((name) => (
            <span key={name} className="starter-card__chip">
              {name}
            </span>
          ))}
          {starter.hidden_decks.map((name) => (
            <span key={name} className="starter-card__chip starter-card__chip--hidden" title="Hidden from players until you show it">
              {name}
            </span>
          ))}
        </span>
      )}
    </label>
  );
}
