import { useState } from 'react';
import { useAllSensorContacts, useContacts, useCrew } from '../../hooks/useShipData';
import type { Contact, ThreatLevel, TurnEntry, TurnEntryCreate } from '../../types';
import { SIDE_LABELS } from '../../utils/turnOrder';
import { SideMark } from '../shared/SideMark';
import { ModalFrame } from '../ui/ModalFrame';
import './TurnAddModal.css';

interface Candidate extends TurnEntryCreate {
  /** Of the crew member or contact, because two contacts may share a name */
  key: string;
  source: string;
}

interface TurnAddModalProps {
  /** Who is in the order already, and so not offered again */
  present: TurnEntry[];
  onAdd: (entries: TurnEntryCreate[]) => Promise<unknown>;
  onClose: () => void;
}

/** Picks people for the turn order from the ship's own lists, or by typing a name. */
export function TurnAddModal({ present, onAdd, onClose }: TurnAddModalProps) {
  const { data: crew = [] } = useCrew();
  const { data: radar = [] } = useAllSensorContacts();
  const { data: dossiers = [] } = useContacts();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [typed, setTyped] = useState<Candidate[]>([]);
  const [name, setName] = useState('');
  const [side, setSide] = useState<ThreatLevel>('hostile');
  const [saving, setSaving] = useState(false);

  // Each entry in the order takes one candidate of its name off the list
  const taken = present.map((entry) => entry.name);
  const offer = (candidates: Candidate[]) =>
    candidates.filter((candidate) => {
      const at = taken.indexOf(candidate.name);
      if (at >= 0) taken.splice(at, 1);
      return at < 0;
    });
  const onRadar = radar.filter((contact) => !contact.lost_contact_at);
  // A dossier says more about someone who is listed already
  const isListed = (dossier: Contact) =>
    onRadar.some((contact) => contact.contact_id === dossier.id || contact.label === dossier.name);
  const crewList = offer(
    crew.map(({ id, name, role }) => ({ key: id, name, side: 'friendly', hidden: false, source: role || 'Crew' })),
  );
  const contactList = offer([
    ...onRadar.map((contact) => ({
      key: contact.id,
      name: contact.label,
      side: contact.threat_level,
      hidden: !contact.visible,
      source: contact.visible ? 'On radar' : 'Hidden',
    })),
    ...dossiers.filter((dossier) => !isListed(dossier)).map(({ id, name, threat_level, role }) => ({
      key: id, name, side: threat_level, hidden: false, source: role || 'Contact',
    })),
  ]);

  const pending: Candidate[] = name.trim() ? [{ key: '', name: name.trim(), side, hidden: false, source: '' }] : [];
  const chosen = [...[...crewList, ...contactList].filter((candidate) => picked.has(candidate.key)), ...typed, ...pending];

  const toggle = (candidate: Candidate) => {
    const next = new Set(picked);
    if (!next.delete(candidate.key)) next.add(candidate.key);
    setPicked(next);
  };
  const addTyped = () => {
    setTyped([...typed, ...pending]);
    setName('');
  };
  const save = async () => {
    setSaving(true);
    try {
      await onAdd(chosen.map(({ name, side, hidden }) => ({ name, side, hidden })));
      onClose();
    } catch {
      setSaving(false); // MutationErrorToasts says why
    }
  };

  const column = (heading: string, candidates: Candidate[], empty: string) => (
    <fieldset className="turn-add__group">
      <legend>{heading}</legend>
      {candidates.length === 0 && <p className="turn-add__empty">{empty}</p>}
      {candidates.map((candidate) => (
        <label key={candidate.key} className="turn-add__choice">
          <input type="checkbox" checked={picked.has(candidate.key)} onChange={() => toggle(candidate)} />
          <SideMark side={candidate.side} />
          <span className="turn-add__name">{candidate.name}</span>
          <span className="turn-add__source">{candidate.source}</span>
        </label>
      ))}
    </fieldset>
  );

  return (
    <ModalFrame label="Add to the turn order" className="modal-content turn-add" onClose={onClose}>
      <div className="modal-header">
        <h3>Add to the turn order</h3>
        <button type="button" className="modal-close" onClick={onClose} aria-label="Close">&times;</button>
      </div>
      <div className="modal-body">
        <div className="turn-add__columns">
          {column('Crew', crewList, 'No one left to add.')}
          {column('Contacts', contactList, 'No one left to add.')}
        </div>
        <fieldset className="turn-add__group">
          <legend>Someone else</legend>
          {typed.map((candidate, index) => (
            <div key={index} className="turn-add__choice">
              <SideMark side={candidate.side} />
              <span className="turn-add__name">{candidate.name}</span>
              <button
                type="button"
                className="modal-close"
                aria-label={`Don't add ${candidate.name}`}
                onClick={() => setTyped(typed.filter((_, i) => i !== index))}
              >
                &times;
              </button>
            </div>
          ))}
          <form
            className="turn-add__new"
            onSubmit={(e) => {
              e.preventDefault();
              if (pending.length > 0) addTyped();
            }}
          >
            <input
              type="text"
              aria-label="Name"
              placeholder="Name"
              maxLength={200}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <select aria-label="Side" value={side} onChange={(e) => setSide(e.target.value as ThreatLevel)}>
              {Object.entries(SIDE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <button type="submit" className="btn" disabled={pending.length === 0}>One more</button>
          </form>
        </fieldset>
      </div>
      <div className="modal-footer">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" onClick={save} disabled={saving || chosen.length === 0}>
          Add {chosen.length || ''}
        </button>
      </div>
    </ModalFrame>
  );
}
