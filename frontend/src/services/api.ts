// API client for Starship HUD backend

const API_BASE = '/api';

/** Error thrown for non-2xx API responses; carries the HTTP status. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function isApiError(err: unknown, status?: number): err is ApiError {
  return err instanceof ApiError && (status === undefined || err.status === status);
}

/** Fired on any 401 from a non-auth endpoint so AuthContext can end the session. */
export const AUTH_UNAUTHORIZED_EVENT = 'auth:unauthorized';

async function throwApiError(response: Response): Promise<never> {
  if (response.status === 401 && !response.url.includes('/api/auth/')) {
    window.dispatchEvent(new Event(AUTH_UNAUTHORIZED_EVENT));
  }
  const body = await response.json().catch(() => ({ detail: 'Request failed' }));
  const detail = body?.detail;
  // FastAPI validation errors (422) return a list of {loc, msg} objects
  const message = Array.isArray(detail)
    ? detail.map((d: { msg?: string }) => d.msg).filter(Boolean).join('; ')
    : detail;
  throw new ApiError(response.status, message || `HTTP ${response.status}`);
}

// The server leaves out what players may not see, although the caller is a GM
const viewAs = (): HeadersInit => (isViewscreen() ? { 'X-View-As': 'player' } : {});

async function request<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    headers: {
      'Content-Type': 'application/json',
      ...viewAs(),
      ...options.headers,
    },
    ...options,
  });

  if (!response.ok) {
    await throwApiError(response);
  }

  return response.json();
}

// Authentication
export const authApi = {
  login: (username: string, password: string) =>
    request<LoginResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
      credentials: 'include',
    }),
  logout: () =>
    request<{ message: string }>('/auth/logout', {
      method: 'POST',
      credentials: 'include',
    }),
  me: () =>
    request<UserPublic>('/auth/me', {
      credentials: 'include',
    }),
  updateMe: (data: { display_name?: string }) =>
    request<UserPublic>('/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(data),
      credentials: 'include',
    }),
  changePassword: (currentPassword: string | null, newPassword: string) =>
    request<{ message: string }>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({
        ...(currentPassword && { current_password: currentPassword }),
        new_password: newPassword,
      }),
      credentials: 'include',
    }),
  status: () =>
    request<AuthStatus>('/auth/status', {
      credentials: 'include',
    }),
  myShips: () =>
    request<MyShipAccess[]>('/auth/my-ships', {
      credentials: 'include',
    }),
};

// User Management (admin only)
export const usersApi = {
  list: () =>
    request<User[]>('/users', {
      credentials: 'include',
    }),
  get: (id: string) =>
    request<User>(`/users/${id}`, {
      credentials: 'include',
    }),
  create: (data: UserCreate) =>
    request<UserCreateResponse>('/users', {
      method: 'POST',
      body: JSON.stringify(data),
      credentials: 'include',
    }),
  update: (id: string, data: UserUpdate) =>
    request<User>(`/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
      credentials: 'include',
    }),
  delete: (id: string) =>
    request<void>(`/users/${id}`, {
      method: 'DELETE',
      credentials: 'include',
    }),
  resetPassword: (id: string) =>
    request<ResetPasswordResponse>(`/users/${id}/reset-password`, {
      method: 'POST',
      credentials: 'include',
    }),
  getShipAccess: (id: string) =>
    request<ShipAccessWithShip[]>(`/users/${id}/ships`, {
      credentials: 'include',
    }),
};

// Ship Access (admin only)
export const shipAccessApi = {
  list: (shipId: string) =>
    request<ShipAccessWithUser[]>(`/ships/${shipId}/access`, {
      credentials: 'include',
    }),
  grant: (shipId: string, data: ShipAccessCreate) =>
    request<ShipAccessWithUser>(`/ships/${shipId}/access`, {
      method: 'POST',
      body: JSON.stringify(data),
      credentials: 'include',
    }),
  update: (shipId: string, userId: string, data: ShipAccessUpdate) =>
    request<ShipAccessWithUser>(`/ships/${shipId}/access/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
      credentials: 'include',
    }),
  revoke: (shipId: string, userId: string) =>
    request<void>(`/ships/${shipId}/access/${userId}`, {
      method: 'DELETE',
      credentials: 'include',
    }),
};

// Theme Settings
export interface ThemeSettings {
  font_display: string;
  font_mono: string;
  accent_primary: string;
  accent_secondary: string;
}

export const themeApi = {
  get: () =>
    request<ThemeSettings>('/theme', {
      credentials: 'include',
    }),
  set: (settings: ThemeSettings) =>
    request<ThemeSettings>('/theme', {
      method: 'POST',
      body: JSON.stringify(settings),
      credentials: 'include',
    }),
  reset: () =>
    request<ThemeSettings>('/theme', {
      method: 'DELETE',
      credentials: 'include',
    }),
};

// Ships
export const shipsApi = {
  list: () => request<Ship[]>('/ships'),
  get: (id: string, signal?: AbortSignal) => request<Ship>(`/ships/${id}`, { signal }),
  starters: () => request<StarterInfo[]>('/ships/starters'),
  create: (data: ShipCreate) =>
    request<Ship>('/ships', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: ShipUpdate) =>
    request<Ship>(`/ships/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ deleted: boolean }>(`/ships/${id}`, { method: 'DELETE' }),
  getPosture: (id: string) => request<PostureState>(`/ships/${id}/posture`),
  updatePosture: (id: string, posture: string, reason?: string) =>
    request<PostureState>(`/ships/${id}/posture?posture=${posture}${reason ? `&reason=${reason}` : ''}`, {
      method: 'PATCH',
    }),
  sendHail: (id: string) => request<PostureState>(`/ships/${id}/hail`, { method: 'POST' }),
  clearHail: (id: string) => request<PostureState>(`/ships/${id}/hail`, { method: 'DELETE' }),
};

// Panels
export const panelsApi = {
  list: (shipId?: string) =>
    request<Panel[]>(`/panels${shipId ? `?ship_id=${shipId}` : ''}`),
  listByStation: (shipId: string) =>
    request<Record<string, Panel[]>>(`/panels/by-station?ship_id=${shipId}`),
  get: (id: string) => request<PanelWithWidgets>(`/panels/${id}`),
  getBySlug: (shipId: string, slug: string) =>
    request<PanelWithWidgets>(`/ships/${shipId}/panels/${slug}`),
  create: (data: Partial<Panel>) =>
    request<Panel>('/panels', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Patch<Panel>) =>
    request<Panel>(`/panels/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ deleted: boolean }>(`/panels/${id}`, { method: 'DELETE' }),
  updateLayout: (id: string, widgets: { id: string; x: number; y: number; width: number; height: number }[]) =>
    request<{ updated: number }>(`/panels/${id}/layout`, {
      method: 'POST',
      body: JSON.stringify(widgets),
    }),
};

// Widgets
export const widgetsApi = {
  create: (panelId: string, data: Partial<WidgetInstance>) =>
    request<WidgetInstance>(`/panels/${panelId}/widgets`, {
      method: 'POST',
      body: JSON.stringify({ ...data, panel_id: panelId }),
    }),
  update: (id: string, data: Patch<WidgetInstance>) =>
    request<WidgetInstance>(`/panels/widgets/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  delete: (id: string) =>
    request<{ deleted: boolean }>(`/panels/widgets/${id}`, { method: 'DELETE' }),
  duplicate: (id: string, targetPanelId?: string) =>
    request<WidgetInstance>(
      `/panels/widgets/${id}/duplicate${targetPanelId ? `?target_panel_id=${targetPanelId}` : ''}`,
      { method: 'POST' }
    ),
};

// System States
export const systemStatesApi = {
  list: (shipId?: string, category?: string) => {
    const params = new URLSearchParams();
    if (shipId) params.append('ship_id', shipId);
    if (category) params.append('category', category);
    const queryString = params.toString();
    return request<SystemState[]>(`/system-states${queryString ? `?${queryString}` : ''}`);
  },
  get: (id: string) => request<SystemState>(`/system-states/${id}`),
  create: (data: SystemStateCreate) =>
    request<SystemState>('/system-states', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  update: (id: string, data: Patch<SystemState>) =>
    request<SystemState>(`/system-states/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  delete: (id: string) =>
    request<{ deleted: boolean }>(`/system-states/${id}`, { method: 'DELETE' }),
  bulkReset: (data: BulkResetRequest) =>
    request<BulkResetResult>('/system-states/bulk-reset', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
};

// Events
export const eventsApi = {
  list: (shipId: string, options?: { limit?: number; types?: string; transmitted?: boolean; source?: string }) => {
    const params = new URLSearchParams();
    params.append('ship_id', shipId);
    if (options?.limit) params.append('limit', String(options.limit));
    if (options?.types) params.append('types', options.types);
    if (options?.transmitted !== undefined) params.append('transmitted', String(options.transmitted));
    if (options?.source) params.append('source', options.source);
    return request<ShipEvent[]>(`/events?${params.toString()}`);
  },
  get: (id: string) => request<ShipEvent>(`/events/${id}`),
  create: (data: { ship_id: string; type: string; severity: string; message: string; data?: Record<string, unknown>; transmitted?: boolean; source?: string }) =>
    request<ShipEvent>('/events', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Patch<ShipEvent>) =>
    request<ShipEvent>(`/events/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  /** A success returns the readable message; until then players only have it blacked out. */
  attemptDecryption: (id: string, success: boolean) =>
    request<ShipEvent>(`/events/${id}/decryption`, { method: 'POST', body: JSON.stringify({ success }) }),
  /** Takes an alert off the feed; `delete` also removes it from the log of its session. */
  clear: (id: string) =>
    request<{ cleared: boolean }>(`/events/${id}/clear`, { method: 'POST' }),
  delete: (id: string) =>
    request<{ deleted: boolean }>(`/events/${id}`, { method: 'DELETE' }),
};

/** Open player screens. The change stream itself is in useLiveUpdates. */
export const liveApi = {
  screens: (shipId: string) => request<OpenScreen[]>(`/live/${shipId}/screens`),
  reportScreen: (shipId: string, screenId: string, data: { name: string; panel_slug: string | null }) =>
    request<{ reported: boolean }>(`/live/${shipId}/screens/${screenId}`, { method: 'PUT', body: JSON.stringify(data) }),
};

// Scenarios
export const scenariosApi = {
  list: (shipId?: string) =>
    request<Scenario[]>(`/scenarios${shipId ? `?ship_id=${shipId}` : ''}`),
  get: (id: string) => request<Scenario>(`/scenarios/${id}`),
  create: (data: ScenarioCreate) =>
    request<Scenario>('/scenarios', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: ScenarioUpdate) =>
    request<Scenario>(`/scenarios/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ deleted: boolean }>(`/scenarios/${id}`, { method: 'DELETE' }),
  execute: (id: string) =>
    request<ScenarioExecuteResult>(`/scenarios/${id}/execute`, { method: 'POST' }),
  rehearse: (id: string) =>
    request<ScenarioRehearsalResult>(`/scenarios/${id}/rehearse`, { method: 'POST' }),
  /** The last runs that can be undone, newest first */
  runs: (shipId: string) => request<ScenarioRunRecord[]>(`/scenarios/runs?ship_id=${shipId}`),
  undoRun: (runId: string) =>
    request<{ undone: boolean }>(`/scenarios/runs/${runId}/undo`, { method: 'POST' }),
  /** Timed scenarios with steps to come, soonest first */
  running: (shipId: string) => request<RunningScenario[]>(`/scenarios/running?ship_id=${shipId}`),
  stop: (shipId: string, runningId: string) =>
    request<{ stopped: boolean }>(`/scenarios/running/${runningId}/stop?ship_id=${shipId}`, { method: 'POST' }),
  reorder: (shipId: string, scenarioIds: string[]) =>
    request<Scenario[]>(`/scenarios/reorder?ship_id=${shipId}`, {
      method: 'POST',
      body: JSON.stringify(scenarioIds),
    }),
  duplicate: (id: string) =>
    request<Scenario>(`/scenarios/${id}/duplicate`, { method: 'POST' }),
};

// Assets
export const assetsApi = {
  list: (shipId?: string, assetType?: string) =>
    request<Asset[]>(
      `/assets${shipId ? `?ship_id=${shipId}` : ''}${assetType ? `${shipId ? '&' : '?'}asset_type=${assetType}` : ''}`
    ),
  get: (id: string) => request<Asset>(`/assets/${id}`),
  create: (data: Partial<Asset> & { ship_id: string }) =>
    request<Asset>('/assets', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Patch<Asset>) =>
    request<Asset>(`/assets/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ deleted: boolean }>(`/assets/${id}`, { method: 'DELETE' }),
  fire: (id: string) =>
    request<Asset>(`/assets/${id}/fire`, { method: 'POST' }),
};

// Timers (Countdown/Countup Displays)
export const gameSessionsApi = {
  list: (shipId: string) => request<GameSession[]>(`/game-sessions?ship_id=${shipId}`),
  events: (id: string) => request<ShipEvent[]>(`/game-sessions/${id}/events`),
  start: (shipId: string, title: string | null) =>
    request<GameSession>('/game-sessions', { method: 'POST', body: JSON.stringify({ ship_id: shipId, title }) }),
  end: (id: string) => request<GameSession>(`/game-sessions/${id}/end`, { method: 'POST' }),
  update: (id: string, data: Patch<Pick<GameSession, 'title' | 'recap'>>) =>
    request<GameSession>(`/game-sessions/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  share: (id: string) => request<GameSession>(`/game-sessions/${id}/share`, { method: 'POST' }),
  unshare: (id: string) => request<GameSession>(`/game-sessions/${id}/share`, { method: 'DELETE' }),
  delete: (id: string) => request<{ deleted: boolean }>(`/game-sessions/${id}`, { method: 'DELETE' }),
  previewDraft: (id: string) => request<RecapPreview>(`/game-sessions/${id}/draft`),
  draft: (id: string) => request<RecapRequest>(`/game-sessions/${id}/draft`, { method: 'POST' }),
};

// The optional AI model that drafts recaps
export const recapApi = {
  getSettings: () => request<RecapSettings>('/recap-settings'),
  updateSettings: (data: RecapSettingsUpdate) =>
    request<RecapSettings>('/recap-settings', { method: 'PATCH', body: JSON.stringify(data) }),
  test: () => request<RecapRequest>('/recap-settings/test', { method: 'POST' }),
  listModels: () => request<string[]>('/recap-settings/models'),
  /** Without a filter every ship's, which only an admin may ask for */
  requests: (filter: { shipId: string; sessionId: string } | null) =>
    request<RecapRequest[]>(
      `/recap-requests${filter ? `?ship_id=${filter.shipId}&session_id=${filter.sessionId}` : ''}`,
    ),
};

/** Who acts when. Every change returns the new order */
export const turnOrderApi = {
  get: (shipId: string, visibleOnly: boolean) =>
    request<TurnOrder>(`/turn-order/${shipId}${visibleOnly ? '?visible_only=true' : ''}`),
  setActive: (shipId: string, active: boolean) =>
    request<TurnOrder>(`/turn-order/${shipId}`, { method: 'PATCH', body: JSON.stringify({ active }) }),
  /** `seen` is the order on the GM's screen, so that a double click moves one turn */
  step: (shipId: string, to: 'next' | 'previous', seen: TurnOrder) =>
    request<TurnOrder>(`/turn-order/${shipId}/${to}`, {
      method: 'POST',
      body: JSON.stringify({ current_id: seen.current_id, round: seen.round }),
    }),
  restart: (shipId: string) => request<TurnOrder>(`/turn-order/${shipId}/restart`, { method: 'POST' }),
  reorder: (shipId: string, entryIds: string[]) =>
    request<TurnOrder>(`/turn-order/${shipId}/reorder`, {
      method: 'POST',
      body: JSON.stringify({ entry_ids: entryIds }),
    }),
  add: (shipId: string, entries: TurnEntryCreate[]) =>
    request<TurnOrder>(`/turn-order/${shipId}/entries`, { method: 'POST', body: JSON.stringify({ entries }) }),
  setHidden: (shipId: string, entryId: string, hidden: boolean) =>
    request<TurnOrder>(`/turn-order/${shipId}/entries/${entryId}`, {
      method: 'PATCH',
      body: JSON.stringify({ hidden }),
    }),
  remove: (shipId: string, entryId: string) =>
    request<TurnOrder>(`/turn-order/${shipId}/entries/${entryId}`, { method: 'DELETE' }),
  removeAll: (shipId: string) => request<TurnOrder>(`/turn-order/${shipId}/entries`, { method: 'DELETE' }),
};

export const timersApi = {
  list: (shipId?: string, visibleOnly?: boolean, gmOnly?: boolean) => {
    const params = new URLSearchParams();
    if (shipId) params.append('ship_id', shipId);
    if (visibleOnly) params.append('visible_only', 'true');
    if (gmOnly !== undefined) params.append('gm_only', String(gmOnly));
    const query = params.toString();
    return request<Timer[]>(`/timers${query ? `?${query}` : ''}`);
  },
  get: (id: string) => request<Timer>(`/timers/${id}`),
  create: (data: TimerCreate) =>
    request<Timer>('/timers', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: TimerUpdate) =>
    request<Timer>(`/timers/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ deleted: boolean }>(`/timers/${id}`, { method: 'DELETE' }),
  trigger: (id: string) =>
    request<{ triggered: boolean; scenario_executed: boolean }>(`/timers/${id}/trigger`, { method: 'POST' }),
  pause: (id: string) =>
    request<Timer>(`/timers/${id}/pause`, { method: 'POST' }),
  resume: (id: string) =>
    request<Timer>(`/timers/${id}/resume`, { method: 'POST' }),
  reset: (id: string) =>
    request<Timer>(`/timers/${id}/reset`, { method: 'POST' }),
};

// Cargo
export const cargoApi = {
  list: (shipId?: string, category?: string, unplaced?: boolean) => {
    const params = new URLSearchParams();
    if (shipId) params.append('ship_id', shipId);
    if (category) params.append('category', category);
    if (unplaced !== undefined) params.append('unplaced', String(unplaced));
    const query = params.toString();
    return request<Cargo[]>(`/cargo${query ? `?${query}` : ''}`);
  },
  listWithLocations: (shipId?: string) =>
    request<CargoWithLocation[]>(`/cargo/with-locations${shipId ? `?ship_id=${shipId}` : ''}`),
  get: (id: string) => request<Cargo>(`/cargo/${id}`),
  create: (data: Partial<Cargo> & { ship_id: string }) =>
    request<Cargo>('/cargo', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Patch<Cargo>) =>
    request<Cargo>(`/cargo/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ deleted: boolean }>(`/cargo/${id}`, { method: 'DELETE' }),
};

// Cargo Bays
export const cargoBaysApi = {
  list: (shipId?: string) =>
    request<CargoBay[]>(`/cargo-bays${shipId ? `?ship_id=${shipId}` : ''}`),
  get: (id: string) => request<CargoBay>(`/cargo-bays/${id}`),
  getWithPlacements: (id: string) =>
    request<CargoBayWithPlacements>(`/cargo-bays/${id}/with-placements`),
  create: (data: Partial<CargoBay> & { ship_id: string }) =>
    request<CargoBay>('/cargo-bays', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Patch<CargoBay>) =>
    request<CargoBay>(`/cargo-bays/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ deleted: boolean }>(`/cargo-bays/${id}`, { method: 'DELETE' }),
};

// Cargo Categories
export const cargoCategoriesApi = {
  list: (shipId?: string) =>
    request<CargoCategory[]>(`/cargo-categories${shipId ? `?ship_id=${shipId}` : ''}`),
  get: (id: string) => request<CargoCategory>(`/cargo-categories/${id}`),
  create: (data: Partial<CargoCategory> & { ship_id: string }) =>
    request<CargoCategory>('/cargo-categories', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Patch<CargoCategory>) =>
    request<CargoCategory>(`/cargo-categories/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ deleted: boolean }>(`/cargo-categories/${id}`, { method: 'DELETE' }),
};

// System Categories
export const systemCategoriesApi = {
  list: (shipId?: string) =>
    request<SystemCategory[]>(`/system-categories${shipId ? `?ship_id=${shipId}` : ''}`),
  get: (id: string) => request<SystemCategory>(`/system-categories/${id}`),
  create: (data: Partial<SystemCategory> & { ship_id: string; name: string; color: string }) =>
    request<SystemCategory>('/system-categories', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Patch<SystemCategory>) =>
    request<SystemCategory>(`/system-categories/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ deleted: boolean }>(`/system-categories/${id}`, { method: 'DELETE' }),
};

// Cargo Placements
export const cargoPlacementsApi = {
  list: (bayId?: string, cargoId?: string) => {
    const params = new URLSearchParams();
    if (bayId) params.append('bay_id', bayId);
    if (cargoId) params.append('cargo_id', cargoId);
    const query = params.toString();
    return request<CargoPlacement[]>(`/cargo-placements${query ? `?${query}` : ''}`);
  },
  get: (id: string) => request<CargoPlacement>(`/cargo-placements/${id}`),
  validate: (data: { cargo_id: string; bay_id: string; x: number; y: number; rotation?: number }) =>
    request<{ valid: boolean; reason?: string; occupied_tiles: [number, number][] }>(
      '/cargo-placements/validate',
      { method: 'POST', body: JSON.stringify(data) }
    ),
  create: (data: { cargo_id: string; bay_id: string; x: number; y: number; rotation?: number }) =>
    request<CargoPlacement>('/cargo-placements', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: { x?: number; y?: number; rotation?: number }) =>
    request<CargoPlacement>(`/cargo-placements/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ deleted: boolean }>(`/cargo-placements/${id}`, { method: 'DELETE' }),
  deleteByCargo: (cargoId: string) =>
    request<{ deleted: boolean }>(`/cargo-placements/by-cargo/${cargoId}`, { method: 'DELETE' }),
  getShapes: () =>
    request<Record<string, Array<{ variant: number; tiles: [number, number][]; tile_count: number }>>>(
      '/cargo-placements/shapes/all'
    ),
};

// Contacts
export const contactsApi = {
  list: (shipId?: string, threatLevel?: string) =>
    request<Contact[]>(
      `/contacts${shipId ? `?ship_id=${shipId}` : ''}${threatLevel ? `${shipId ? '&' : '?'}threat_level=${threatLevel}` : ''}`
    ),
  get: (id: string) => request<Contact>(`/contacts/${id}`),
  create: (data: Partial<Contact> & { ship_id: string }) =>
    request<Contact>('/contacts', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Patch<Contact>) =>
    request<Contact>(`/contacts/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ deleted: boolean }>(`/contacts/${id}`, { method: 'DELETE' }),
};

// Crew
export const crewApi = {
  list: (shipId?: string, status?: string, isNpc?: boolean) => {
    const params = new URLSearchParams();
    if (shipId) params.append('ship_id', shipId);
    if (status) params.append('status', status);
    if (isNpc !== undefined) params.append('is_npc', String(isNpc));
    const queryString = params.toString();
    return request<Crew[]>(`/crew${queryString ? `?${queryString}` : ''}`);
  },
  get: (id: string) => request<Crew>(`/crew/${id}`),
  create: (data: Partial<Crew> & { ship_id: string }) =>
    request<Crew>('/crew', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Patch<Crew>) =>
    request<Crew>(`/crew/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ deleted: boolean }>(`/crew/${id}`, { method: 'DELETE' }),
};

// Sensor Contacts (radar/sensor display)
export const sensorContactsApi = {
  list: (shipId?: string, visible?: boolean, threatLevel?: ThreatLevel) => {
    const params = new URLSearchParams();
    if (shipId) params.append('ship_id', shipId);
    if (visible !== undefined) params.append('visible', String(visible));
    if (threatLevel) params.append('threat_level', threatLevel);
    const queryString = params.toString();
    return request<SensorContact[]>(`/sensor-contacts${queryString ? `?${queryString}` : ''}`);
  },
  listWithDossiers: (shipId?: string, visible?: boolean, threatLevel?: ThreatLevel) => {
    const params = new URLSearchParams();
    if (shipId) params.append('ship_id', shipId);
    if (visible !== undefined) params.append('visible', String(visible));
    if (threatLevel) params.append('threat_level', threatLevel);
    const queryString = params.toString();
    return request<SensorContactWithDossier[]>(`/sensor-contacts/with-dossiers${queryString ? `?${queryString}` : ''}`);
  },
  get: (id: string) => request<SensorContact>(`/sensor-contacts/${id}`),
  create: (data: SensorContactCreate) =>
    request<SensorContact>('/sensor-contacts', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: SensorContactUpdate) =>
    request<SensorContact>(`/sensor-contacts/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  reveal: (id: string) =>
    request<SensorContact>(`/sensor-contacts/${id}/reveal`, { method: 'PATCH' }),
  hide: (id: string) =>
    request<SensorContact>(`/sensor-contacts/${id}/hide`, { method: 'PATCH' }),
  delete: (id: string) =>
    request<{ deleted: boolean }>(`/sensor-contacts/${id}`, { method: 'DELETE' }),
};

// Holomap
export const holomapApi = {
  // Layers
  listLayers: (shipId?: string, visibleOnly = false) =>
    request<HolomapLayer[]>(
      `/holomap/layers${shipId ? `?ship_id=${shipId}` : ''}${visibleOnly ? `${shipId ? '&' : '?'}visible=true` : ''}`
    ),
  getLayer: (id: string, visibleMarkersOnly = false) =>
    request<HolomapLayerWithMarkers>(`/holomap/layers/${id}${visibleMarkersOnly ? '?visible_markers_only=true' : ''}`),
  createLayer: (data: Partial<HolomapLayer> & { ship_id: string }) =>
    request<HolomapLayer>('/holomap/layers', { method: 'POST', body: JSON.stringify(data) }),
  updateLayer: (id: string, data: Patch<HolomapLayer>) =>
    request<HolomapLayer>(`/holomap/layers/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteLayer: (id: string) =>
    request<{ deleted: boolean }>(`/holomap/layers/${id}`, { method: 'DELETE' }),
  // Markers
  listAllMarkers: (shipId?: string) =>
    request<HolomapMarker[]>(`/holomap/markers${shipId ? `?ship_id=${shipId}` : ''}`),
  listMarkers: (layerId: string) =>
    request<HolomapMarker[]>(`/holomap/layers/${layerId}/markers`),
  createMarker: (layerId: string, data: Partial<HolomapMarker>) =>
    request<HolomapMarker>(`/holomap/layers/${layerId}/markers`, { method: 'POST', body: JSON.stringify(data) }),
  getMarker: (id: string) => request<HolomapMarker>(`/holomap/markers/${id}`),
  updateMarker: (id: string, data: Patch<HolomapMarker>) =>
    request<HolomapMarker>(`/holomap/markers/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteMarker: (id: string) =>
    request<{ deleted: boolean }>(`/holomap/markers/${id}`, { method: 'DELETE' }),
  // Image upload
  uploadLayerImage: async (layerId: string, file: File): Promise<HolomapImageUploadResponse> => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await fetch(`${API_BASE}/holomap/layers/${layerId}/upload`, {
      method: 'POST',
      headers: viewAs(),
      body: formData,
    });
    if (!response.ok) {
      await throwApiError(response);
    }
    return response.json();
  },
  deleteLayerImage: (layerId: string) =>
    request<{ deleted: boolean; image_url: string }>(`/holomap/layers/${layerId}/image`, { method: 'DELETE' }),
};

// Tasks
export const tasksApi = {
  list: (shipId?: string, station?: string, status?: string, visible?: boolean) => {
    const params = new URLSearchParams();
    if (shipId) params.append('ship_id', shipId);
    if (station) params.append('station', station);
    if (status) params.append('status', status);
    if (visible !== undefined) params.append('visible', String(visible));
    const queryString = params.toString();
    return request<Task[]>(`/tasks${queryString ? `?${queryString}` : ''}`);
  },
  get: (id: string) => request<Task>(`/tasks/${id}`),
  create: (data: Partial<Task> & { ship_id: string; title: string; station: string }) =>
    request<Task>('/tasks', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: { status?: string; claimed_by?: string; title?: string; description?: string; station?: string; time_limit?: number; visible?: boolean }) =>
    request<Task>(`/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  claim: (id: string) =>
    request<Task>(`/tasks/${id}/claim`, { method: 'POST' }),
  complete: (id: string, status: 'succeeded' | 'failed') =>
    request<Task>(`/tasks/${id}/complete?status=${status}`, { method: 'POST' }),
  delete: (id: string) =>
    request<{ deleted: boolean }>(`/tasks/${id}`, { method: 'DELETE' }),
};

// Widget Asset Uploads
export interface WidgetAsset {
  url: string;
  image_url: string;  // backwards compat alias
  filename: string;
  original_filename?: string;  // Original filename from upload
  display_name?: string;  // User-editable display name
  type: 'image' | 'audio';
}

export const widgetAssetsApi = {
  list: (): Promise<WidgetAsset[]> =>
    request('/uploads/widget-assets'),
  upload: async (file: File): Promise<WidgetAsset> => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await fetch(`${API_BASE}/uploads/widget-assets`, {
      method: 'POST',
      headers: viewAs(),
      body: formData,
    });
    if (!response.ok) {
      await throwApiError(response);
    }
    return response.json();
  },
  uploadBatch: async (files: File[]): Promise<(WidgetAsset | { error: string; filename: string })[]> => {
    const formData = new FormData();
    files.forEach(file => formData.append('files', file));
    const response = await fetch(`${API_BASE}/uploads/widget-assets/batch`, {
      method: 'POST',
      headers: viewAs(),
      body: formData,
    });
    if (!response.ok) {
      await throwApiError(response);
    }
    return response.json();
  },
  rename: (filename: string, displayName: string): Promise<WidgetAsset> =>
    request(`/uploads/widget-assets/${filename}`, {
      method: 'PATCH',
      body: JSON.stringify({ display_name: displayName }),
    }),
  delete: (imageUrl: string) =>
    request<{ deleted: boolean }>(
      `/uploads/widget-assets?image_url=${encodeURIComponent(imageUrl)}`,
      { method: 'DELETE' }
    ),
};

export const sectorMapApi = {
  // Maps
  list: (shipId?: string): Promise<SectorMap[]> => {
    const qs = shipId ? `?ship_id=${shipId}` : '';
    return request(`/sector-maps${qs}`);
  },
  getActive: (shipId: string, visibleOnly = true): Promise<SectorMapWithObjects> =>
    request(`/sector-maps/active?ship_id=${shipId}&visible_only=${visibleOnly}`),
  get: (id: string, visibleOnly = false): Promise<SectorMapWithObjects> =>
    request(`/sector-maps/${id}?visible_only=${visibleOnly}`),
  create: (data: Partial<SectorMap> & { ship_id: string }): Promise<SectorMap> =>
    request('/sector-maps', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Patch<SectorMap>): Promise<SectorMap> =>
    request(`/sector-maps/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  delete: (id: string): Promise<{ deleted: boolean }> =>
    request(`/sector-maps/${id}`, { method: 'DELETE' }),
  setActive: (id: string): Promise<SectorMap> =>
    request(`/sector-maps/${id}/set-active`, { method: 'POST' }),
  deactivate: (id: string): Promise<SectorMap> =>
    request(`/sector-maps/${id}/deactivate`, { method: 'POST' }),

  // Sprites
  listSprites: (shipId?: string): Promise<SectorSprite[]> => {
    const qs = shipId ? `?ship_id=${shipId}` : '';
    return request(`/sector-maps/sprites/list${qs}`);
  },
  createSprite: (data: Partial<SectorSprite> & { ship_id: string; image_url: string }): Promise<SectorSprite> =>
    request('/sector-maps/sprites', { method: 'POST', body: JSON.stringify(data) }),
  updateSprite: (id: string, data: Patch<SectorSprite>): Promise<SectorSprite> =>
    request(`/sector-maps/sprites/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteSprite: (id: string): Promise<{ deleted: boolean }> =>
    request(`/sector-maps/sprites/${id}`, { method: 'DELETE' }),

  // Map Objects
  listObjects: (mapId: string, visibleOnly = false): Promise<SectorMapObject[]> =>
    request(`/sector-maps/${mapId}/objects?visible_only=${visibleOnly}`),
  createObject: (
    mapId: string,
    data: Partial<SectorMapObject> & { hex_q: number; hex_r: number }
  ): Promise<SectorMapObject> =>
    request(`/sector-maps/${mapId}/objects`, { method: 'POST', body: JSON.stringify({ ...data, map_id: mapId }) }),
  updateObject: (id: string, data: Patch<SectorMapObject>): Promise<SectorMapObject> =>
    request(`/sector-maps/objects/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteObject: (id: string): Promise<{ deleted: boolean }> =>
    request(`/sector-maps/objects/${id}`, { method: 'DELETE' }),

  // Waypoints
  listWaypoints: (mapId: string): Promise<SectorWaypoint[]> =>
    request(`/sector-maps/${mapId}/waypoints`),
  createWaypoint: (mapId: string, data: Partial<SectorWaypoint>): Promise<SectorWaypoint> =>
    request(`/sector-maps/${mapId}/waypoints`, { method: 'POST', body: JSON.stringify({ ...data, map_id: mapId }) }),
  updateWaypoint: (id: string, data: Patch<SectorWaypoint>): Promise<SectorWaypoint> =>
    request(`/sector-maps/waypoints/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteWaypoint: (id: string): Promise<{ deleted: boolean }> =>
    request(`/sector-maps/waypoints/${id}`, { method: 'DELETE' }),
  clearGmWaypoints: (mapId: string): Promise<{ deleted: boolean }> =>
    request(`/sector-maps/${mapId}/waypoints/gm`, { method: 'DELETE' }),

  // GM Waypoint Presets
  listGmPresets: (shipId: string): Promise<GmWaypointPreset[]> =>
    request(`/sector-maps/gm-presets?ship_id=${shipId}`),
  createGmPreset: (
    data: Partial<GmWaypointPreset> & { ship_id: string }
  ): Promise<GmWaypointPreset> =>
    request('/sector-maps/gm-presets', { method: 'POST', body: JSON.stringify(data) }),
  updateGmPreset: (id: string, data: Patch<GmWaypointPreset>): Promise<GmWaypointPreset> =>
    request(`/sector-maps/gm-presets/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteGmPreset: (id: string): Promise<{ deleted: boolean }> =>
    request(`/sector-maps/gm-presets/${id}`, { method: 'DELETE' }),
  resetGmPresets: (shipId: string): Promise<GmWaypointPreset[]> =>
    request(`/sector-maps/gm-presets/reset-defaults?ship_id=${shipId}`, { method: 'POST' }),
  reorderGmPresets: (shipId: string, presetIds: string[]): Promise<GmWaypointPreset[]> =>
    request(`/sector-maps/gm-presets/reorder?ship_id=${shipId}`, {
      method: 'POST',
      body: JSON.stringify(presetIds),
    }),
};

// Ship Transfer (Export/Import)
export interface ShipImportResult {
  ship: Ship;
  imported_records: Record<string, number>;
  imported_assets: number;
}

export interface ShipImportConflict {
  conflict: 'ship_name_exists';
  existing_ship: { id: string; name: string };
  suggested_name: string;
}

export type ShipImportResponse = ShipImportResult | ShipImportConflict;

export const shipTransferApi = {
  export: (shipId: string) => {
    // Trigger direct download via browser
    window.location.href = `${API_BASE}/ships/${shipId}/export`;
  },
  import: async (
    file: File,
    options?: { newName?: string; replaceExisting?: boolean }
  ): Promise<ShipImportResponse> => {
    const formData = new FormData();
    formData.append('file', file);
    if (options?.newName) {
      formData.append('new_name', options.newName);
    }
    if (options?.replaceExisting) {
      formData.append('replace_existing', 'true');
    }
    const response = await fetch(`${API_BASE}/ships/import`, {
      method: 'POST',
      headers: viewAs(),
      body: formData,
    });
    if (!response.ok) {
      await throwApiError(response);
    }
    return response.json();
  },
};

// Type imports for the functions above
import type {
  Ship,
  ShipCreate,
  StarterInfo,
  ShipUpdate,
  Panel,
  PanelWithWidgets,
  WidgetInstance,
  SystemState,
  SystemStateCreate,
  ShipEvent,
  Scenario,
  ScenarioCreate,
  ScenarioUpdate,
  ScenarioExecuteResult,
  ScenarioRehearsalResult,
  RunningScenario,
  ScenarioRunRecord,
  PostureState,
  Asset,
  Cargo,
  CargoBay,
  CargoBayWithPlacements,
  CargoCategory,
  SystemCategory,
  CargoPlacement,
  CargoWithLocation,
  Contact,
  Crew,
  ThreatLevel,
  SensorContact,
  SensorContactWithDossier,
  SensorContactCreate,
  SensorContactUpdate,
  BulkResetRequest,
  BulkResetResult,
  HolomapLayer,
  HolomapLayerWithMarkers,
  HolomapMarker,
  HolomapImageUploadResponse,
  Task,
  SectorMap,
  SectorSprite,
  SectorMapObject,
  SectorMapWithObjects,
  SectorWaypoint,
  GmWaypointPreset,
  GameSession,
  RecapPreview,
  RecapRequest,
  RecapSettings,
  RecapSettingsUpdate,
  Timer,
  TimerCreate,
  TimerUpdate,
  TurnEntryCreate,
  TurnOrder,
  // Auth types
  User,
  UserPublic,
  UserCreate,
  UserCreateResponse,
  UserUpdate,
  LoginResponse,
  ResetPasswordResponse,
  AuthStatus,
  ShipAccessWithUser,
  ShipAccessWithShip,
  ShipAccessCreate,
  ShipAccessUpdate,
  MyShipAccess,
  OpenScreen,
  Patch,
} from '../types';
import { isViewscreen } from '../utils/viewscreen';
