import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { RecapExchangeModal } from '../../components/admin/RecapExchangeModal';
import { ToggleSwitch } from '../../components/controls/InlineEditControls';
import { PagedList } from '../../components/widgets/PagedList';
import { useIsAdmin } from '../../contexts/AuthContext';
import { useCurrentShipId } from '../../contexts/ShipContext';
import {
  useListRecapModels,
  useTestRecapModel,
  useUpdateCrew,
  useUpdateRecapSettings,
} from '../../hooks/useMutations';
import { useCrew, useRecapRequests, useRecapSettings, useShip } from '../../hooks/useShipData';
import { useNow } from '../../hooks/useNow';
import type { Crew, RecapRequest, RecapSettings, RecapSettingsUpdate } from '../../types';
import { requestState } from '../../utils/recap';
import { formatClock, formatDay } from '../../utils/time';
import './Admin.css';
import './AdminSettings.css';
import './AdminRecapSettings.css';

const TYPE_A_NAME = '\u0000type';

const SOURCES = [
  { field: 'use_player_log', label: 'Ship log that players saw' },
  { field: 'use_gm_events', label: 'GM-only log entries', risk: 'May spoil the plot' },
  { field: 'use_crew_notes', label: 'Private crew notes', risk: 'May reveal secrets' },
  { field: 'use_shared_notes', label: 'Notes on player consoles' },
] as const;

const PROMPTS = [
  { field: 'system_prompt', fallback: 'default_system_prompt', label: 'Style and rules', rows: 5 },
  { field: 'recap_prompt', fallback: 'default_recap_prompt', label: 'Request', rows: 4 },
] as const;

const STATES = {
  answered: { label: 'Answered', status: 'operational' },
  failed: { label: 'Failed', status: 'critical' },
  waiting: { label: 'Waiting', status: 'degraded' },
  lost: { label: 'No answer', status: 'offline' },
} as const;

export function AdminRecapSettings() {
  const shipId = useCurrentShipId();
  // The server refuses anyone else; this only spares them an empty page
  if (!useIsAdmin()) return <Navigate to={`/${shipId}/admin`} replace />;
  return <SettingsLoader />;
}

function SettingsLoader() {
  const { data: settings, error } = useRecapSettings();
  if (settings) return <SettingsForm settings={settings} />;
  return error ? (
    <div className="admin-empty-state">The settings could not be loaded.</div>
  ) : (
    <div className="admin-loading">Loading settings...</div>
  );
}

function SettingsForm({ settings }: { settings: RecapSettings }) {
  const { data: ship } = useShip();
  const { data: crew = [] } = useCrew();
  // Only what the admin changed, so a change made elsewhere isn't undone by saving
  const [edits, setEdits] = useState<RecapSettingsUpdate>({});
  const [crewEdits, setCrewEdits] = useState<Record<string, boolean>>({});
  const updateSettings = useUpdateRecapSettings();
  const updateCrew = useUpdateCrew();

  const edit = (change: RecapSettingsUpdate) =>
    setEdits((old) =>
      Object.fromEntries(Object.entries({ ...old, ...change }).filter(([, value]) => value !== undefined)),
    );
  const inRecap = (member: Crew) => crewEdits[member.id] ?? member.in_recap;
  const hasChanges = Object.keys(edits).length + Object.keys(crewEdits).length > 0;
  const saving = updateSettings.isPending || updateCrew.isPending;

  const saveSettings = async (changes: RecapSettingsUpdate) => {
    if (Object.keys(changes).length === 0) return;
    await updateSettings.mutateAsync(changes);
    // Unless the admin changed it again while it was being saved
    setEdits((now) => Object.fromEntries(
      Object.entries(now).filter(([field, value]) => value !== changes[field as keyof RecapSettingsUpdate]),
    ));
  };
  const handleSave = async () => {
    try {
      await saveSettings(edits);
      for (const [id, in_recap] of Object.entries(crewEdits)) await updateCrew.mutateAsync({ id, data: { in_recap } });
      setCrewEdits((now) => Object.fromEntries(Object.entries(now).filter(([id, on]) => on !== crewEdits[id])));
    } catch {
      // MutationErrorToasts says why, and what wasn't saved is still marked as changed
    }
  };

  return (
    <div className="admin-page admin-settings">
      <div className="admin-header-row">
        <h2 className="admin-page-title">AI recap drafts</h2>
        <div className="settings-actions recap-settings__head">
          <span className="status-badge status-badge--note">Optional</span>
          <span className="status-badge status-badge--note">Admins only</span>
          <button type="button" className="btn btn-primary" onClick={handleSave} disabled={!hasChanges || saving}>
            Save changes
          </button>
        </div>
      </div>
      <p className="settings-description recap-settings__purpose">
        Connect an AI model that writes a first draft of the "Last time on..." recap after a session. The GM edits the
        draft and decides when players see it. Without a connection, the GM writes recaps by hand.
      </p>

      <div className="recap-settings">
        <div className="recap-settings__column">
          <Connection settings={settings} edits={edits} edit={edit} save={saveSettings} />

          <section className="settings-section">
            <h3 className="settings-section-title">What the AI may read</h3>
            {SOURCES.map((source) => (
              <div key={source.field} className="recap-settings__source">
                <span>{source.label}</span>
                {'risk' in source && <span className="status-badge status-degraded">{source.risk}</span>}
                <ToggleSwitch
                  ariaLabel={source.label}
                  checked={edits[source.field] ?? settings[source.field]}
                  onChange={(on) => edit({ [source.field]: on })}
                />
              </div>
            ))}
            {crew.length > 0 && (
              <div className="recap-settings__characters" role="group" aria-label="Characters">
                <span>Characters on the {ship?.name}</span>
                <div className="recap-settings__chips">
                  {crew.map((member) => (
                    <button
                      key={member.id}
                      type="button"
                      className={`recap-settings__chip ${inRecap(member) ? 'recap-settings__chip--on' : ''}`}
                      aria-pressed={inRecap(member)}
                      onClick={() => setCrewEdits((old) => ({ ...old, [member.id]: !inRecap(member) }))}
                    >
                      {member.name}
                      {!inRecap(member) && ', left out'}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>

        <div className="recap-settings__column">
          <section className="settings-section">
            <h3 className="settings-section-title">Prompts</h3>
            {PROMPTS.map(({ field, fallback, label, rows }) => {
              const value = field in edits ? edits[field] ?? settings[fallback] : settings[field];
              return (
                <div key={field} className="settings-field recap-settings__field">
                  <div className="recap-settings__label">
                    <label htmlFor={field}>{label}</label>
                    {value === settings[fallback] ? (
                      <span className="status-badge status-badge--note">Default</span>
                    ) : (
                      <button type="button" className="btn btn-small" onClick={() => edit({ [field]: null })}>
                        Restore default
                      </button>
                    )}
                  </div>
                  <textarea id={field} rows={rows} value={value} onChange={(e) => edit({ [field]: e.target.value })} />
                </div>
              );
            })}
          </section>
          <Exchanges />
        </div>
      </div>
    </div>
  );
}

interface ConnectionProps {
  settings: RecapSettings;
  edits: RecapSettingsUpdate;
  edit: (change: RecapSettingsUpdate) => void;
  save: (changes: RecapSettingsUpdate) => Promise<void>;
}

function Connection({ settings, edits, edit, save }: ConnectionProps) {
  const listModels = useListRecapModels();
  const test = useTestRecapModel();
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [typing, setTyping] = useState(false);

  const address = 'base_url' in edits ? edits.base_url ?? '' : settings.base_url ?? '';
  const model = 'model' in edits ? edits.model ?? '' : settings.model ?? '';
  const names = listModels.data ?? [];
  const choices = model && !names.includes(model) ? [model, ...names] : names;
  const busy = listModels.isPending || test.isPending;

  const change = (next: RecapSettingsUpdate) => {
    setResult(null);
    edit(next);
  };

  /** The server can only use what is saved, so what was typed here is saved first */
  const contact = async (action: () => Promise<string>) => {
    setResult(null);
    const typed: RecapSettingsUpdate = {};
    if ('base_url' in edits) typed.base_url = edits.base_url;
    if ('api_key' in edits) typed.api_key = edits.api_key;
    if ('model' in edits) typed.model = edits.model;
    try {
      await save(typed);
    } catch {
      return; // MutationErrorToasts says why
    }
    try {
      setResult({ ok: true, text: await action() });
    } catch (error) {
      setResult({ ok: false, text: (error as Error).message });
    }
  };
  const refresh = () => contact(async () => {
    const found = await listModels.mutateAsync();
    if (found.length > 0) setTyping(false);
    return `${found.length} ${found.length === 1 ? 'model' : 'models'} found`;
  });
  const runTest = () => contact(async () => {
    await test.mutateAsync(undefined);
    return `${model} answered`;
  });

  const keyPlaceholder = edits.api_key === null ? 'Removed when you save' : settings.has_key ? 'Saved' : 'None saved';

  return (
    <section className="settings-section">
      <h3 className="settings-section-title">AI connection</h3>
      <div className="settings-field recap-settings__field">
        <label htmlFor="recap-address">Server address (OpenAI-compatible API)</label>
        <input
          id="recap-address"
          type="url"
          value={address}
          placeholder="http://192.168.1.20:11434"
          aria-describedby="recap-address-hint"
          onChange={(e) => change({ base_url: e.target.value })}
        />
        <span id="recap-address-hint" className="recap-settings__hint">
          Works with Ollama, LM Studio, OpenAI and others that offer this API
        </span>
      </div>
      <div className="settings-field recap-settings__field">
        <label htmlFor="recap-key">API key (Ollama needs none)</label>
        <div className="recap-settings__inline">
          <input
            id="recap-key"
            type="password"
            autoComplete="new-password"
            value={edits.api_key ?? ''}
            placeholder={keyPlaceholder}
            // Empty again means no new key. Only "Remove key" takes the saved one away
            onChange={(e) => change({ api_key: e.target.value || undefined })}
          />
          {settings.has_key && edits.api_key !== null && (
            <button type="button" className="btn btn-small btn-danger" onClick={() => change({ api_key: null })}>
              Remove key
            </button>
          )}
        </div>
      </div>
      <div className="settings-field recap-settings__field">
        <label htmlFor="recap-model">Model</label>
        <div className="recap-settings__inline">
          {typing ? (
            <input id="recap-model" value={model} autoFocus onChange={(e) => change({ model: e.target.value })} />
          ) : (
            <select
              id="recap-model"
              value={model}
              onChange={(e) => (e.target.value === TYPE_A_NAME ? setTyping(true) : change({ model: e.target.value }))}
            >
              {!model && <option value="">Choose a model</option>}
              {choices.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
              <option value={TYPE_A_NAME}>Type a name...</option>
            </select>
          )}
          <button type="button" className="btn btn-small" onClick={refresh} disabled={!address || busy}>
            {listModels.isPending ? 'Refreshing...' : 'Refresh list'}
          </button>
          <button type="button" className="btn btn-small" onClick={runTest} disabled={!address || !model || busy}>
            {test.isPending ? 'Testing...' : 'Test'}
          </button>
        </div>
      </div>
      <div className="recap-settings__result" role="status">
        {result && (
          <>
            <span className={`status-badge status-${result.ok ? 'operational' : 'critical'}`}>
              {result.ok ? '● Connected' : '◆ Failed'}
            </span>
            <span>{result.text}</span>
          </>
        )}
      </div>
    </section>
  );
}

function Exchanges() {
  const { data: requests } = useRecapRequests(null);
  const [viewing, setViewing] = useState<RecapRequest | null>(null);
  const now = useNow(true, 10_000);
  const about = (request: RecapRequest) => {
    if (!request.ship_id) return 'Test';
    return `${request.ship_name}, ${request.session_number ? `session ${request.session_number}` : 'deleted session'}`;
  };
  return (
    <section className="settings-section recap-settings__log">
      <h3 className="settings-section-title">What was sent to the AI and received</h3>
      {requests?.length === 0 && <p className="recap-settings__hint">Nothing yet</p>}
      <PagedList>
        {requests?.map((request) => {
          const state = STATES[requestState(request, now)];
          return (
            <div key={request.id} className="recap-settings__request">
              <span className="recap-settings__when">
                {formatDay(request.created_at)}, {formatClock(request.created_at)}
              </span>
              <span className="recap-settings__about">
                {about(request)}
                <span className="recap-settings__when">{request.model}</span>
              </span>
              <span className={`status-badge status-${state.status}`}>{state.label}</span>
              <button type="button" className="btn btn-small" onClick={() => setViewing(request)}>
                View
              </button>
            </div>
          );
        })}
      </PagedList>
      {viewing && (
        <RecapExchangeModal
          title={`${about(viewing)}, ${formatDay(viewing.created_at)}, ${formatClock(viewing.created_at)}`}
          {...viewing}
          messages={viewing.sent}
          onClose={() => setViewing(null)}
        />
      )}
    </section>
  );
}
