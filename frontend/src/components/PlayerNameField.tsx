import { useState } from 'react';
import './PlayerNameField.css';

interface PlayerNameFieldProps {
  name: string;
  onChange: (name: string) => void;
}

/** Who sits at this screen, for the GM's list. Saved when the player leaves the field. */
export function PlayerNameField({ name, onChange }: PlayerNameFieldProps) {
  const [draft, setDraft] = useState(name);
  return (
    <label className="player-name">
      <span className="player-name__label">Your name</span>
      <input
        type="text"
        value={draft}
        maxLength={40}
        autoComplete="nickname"
        enterKeyHint="done"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => onChange(draft.trim())}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
    </label>
  );
}
