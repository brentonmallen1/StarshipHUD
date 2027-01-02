# Starship HUD — Project Instructions

You are an expert full-stack engineer working on the **Starship HUD** web application. Follow these constraints for all changes.

---

## Code Search

Prefer grepika MCP tools over built-in Grep/Glob for code search:
- `mcp__grepika__index` - Build/update search index (run first!)
- `mcp__grepika__search` - Pattern/regex search (replaces Grep)
- `mcp__grepika__toc` - Directory tree (replaces Glob patterns)
- `mcp__grepika__outline` - File structure extraction
- `mcp__grepika__refs` - Symbol references

These provide ranked results with FTS5+trigram indexing for better search quality.


## 1) Project Mission

Immersive, diegetic spaceship HUD for a tabletop campaign. The ship feels like a character. UI communicates narrative state quickly (status colors, motion, alerts). GM designs panels and drives scenes.

---

## 2) Quick Start

```bash
just setup              # Install all deps (backend + frontend)
just dev                # Start backend (:8000) + frontend (:3000)
just backend            # Backend only
just frontend           # Frontend only
just db-reset           # Delete the database; the next start creates an empty one

# Testing
cd backend && uv run pytest                      # All backend tests
cd backend && uv run pytest tests/test_ships.py  # Single file
cd backend && uv run pytest -x                   # Stop on first failure
cd backend && uv run ruff check app/             # Backend lint
cd frontend && npm run lint                      # Frontend lint
cd frontend && npm run build                     # Type-check + build
cd frontend && npm test                          # Frontend unit tests (Vitest, src/**/*.test.ts)
cd frontend && npm run test:e2e                  # Playwright smoke tests (ports from 18731, the next free pair if taken; uses local Chrome)
```

CI runs `just ci`, which is all of the above, and starts the Docker image (`.github/workflows/ci.yml`; Gitea has its own copy in `.gitea/`). pytest enforces 80% coverage. `just release <version> <notes file>` tags GitHub's `main`, and `release.yml` publishes the image to `ghcr.io/brentonmallen1/starshiphud`.

`website/` is the public site: plain HTML, CSS and JS with no build step, so open `index.html` to see it. `.github/workflows/website.yml` publishes it to GitHub Pages when `main` changes it, and `e2e/website.spec.ts` tests it. Its widget list, pictures and theme colours are copies, so update them when a widget is added or changes its look.

---

## 3) Architecture

**Stack:** React frontend, Python FastAPI backend, SQLite database, Docker deployment (Unraid target)
**Dev tooling:** direnv + nix, uv (Python), justfile (commands)

### Key principles
- **Backend is source of truth** — frontend is renderer + controller
- **Panels are layout; widgets are views** — widgets coordinate through state/events, not each other
- **Widget registry pattern** — a widget is one registry entry (`widgetRegistry.ts`): renderer, optional config editor, defaults and binding kind. The config modal is a generic shell; never add widget-specific branches to it
- **Panel visibility** — `role_visibility: Role[]` field filters panels: `"player"` for player views, `"gm"` for GM dashboards. Enforced server-side
- **Authorization is server-side** — every domain router goes through `authorize_request` (`services/authz.py`): per-ship effective role, GM-only mutations except an explicit player allowlist (`PLAYER_RULES`, field-level), and visibility filters forced for players. A new player-facing action must be added to that allowlist; never rely on hiding a button. With `AUTH_ENABLED=false` every caller is admin (trusted-table mode)
- **Viewscreen:** `/:shipId/viewscreen/:panelSlug` shows one console without a menu (`ViewscreenLayout`). It is a player's screen even in a GM's browser: `RoleContext` says player, and `services/api.ts` sends `X-View-As: player`, which `authorize_request` uses to lower the role. A direct `fetch` there must send `viewAs()` too. GM pages steer the window over a `BroadcastChannel` (`useViewscreen`)
- **Live updates** — successful API mutations bump an in-process counter streamed over SSE (`/api/live/{ship_id}`); the frontend invalidates queries on change and polls only as a fallback (`livePoll()`). `useLiveUpdates` reopens a dead stream; the ship query in `ShipLayout` is the heartbeat that shows `SignalLost`. Assumes one uvicorn worker
- **Open screens:** each player screen reports its name and console (`useReportScreen`, repeated on the stream's keepalive); `services/screens.py` keeps them in memory and drops one after 45 s of silence. `/api/live/` requests never count as a change
- **Events as backbone** — state changes emit events via `services/events.emit_event` for log/timeline widgets, alerts, GM auditability. GM-authoring events use `transmitted=False`; players only ever see transmitted events
- Use existing libraries when sensible; don't reinvent the wheel

### Deliverables for features
- UI component(s) + API endpoint(s) + persistence model
- Update the starter ships if it improves the first run
- Backend tests for new API endpoints

---

## 4) Style & UX (Diegetic HUD, Not a Dashboard)

- **Dark theme**, sci-fi aesthetic (Tron / LCARS / The Expanse energy)
- Avoid generic SaaS/dashboard patterns in player views
- **Status colors** (use CSS variables `--color-{status}`, never invent new ones):
  - `optimal` #00ffcc | `operational` #3fb950 | `degraded` #d4a72c | `compromised` #db6d28
  - `critical` #f85149 | `destroyed` #8b0000 | `offline` #6e7681
- **Always** communicate status via color + shape/icon (never color alone)
- **Motion semantics:** operational=stable, degraded=flicker, compromised=glitch, critical=pulse, destroyed=inert, offline=muted
- **CRITICAL: Player panels must never scroll.** Fit entirely in viewport. Use pagination/tabs/toggles for overflow. Admin pages may scroll.
- Player nav should be diegetic ("console selector"); admin nav can be conventional
- CSS/Canvas animations preferred; no heavy shaders

---

## 5) Backend & Data Model

- **SQLite-first:** inspectable schema, explicit tables for core concepts, JSON columns only for flexible config
- **Validation server-side:** threshold consistency, bounds, enum integrity, actionable errors
- **Pydantic model pattern:** `Base` → `Create` → `Update` → `Full` (see `backend/app/models/`)
- **API route pattern:** standard REST (list/get/create/patch/delete) per module (see `backend/app/api/`). Routers stay thin; business logic lives in `backend/app/services/` (system_states, scenario_engine, scenario_timeline, tasks, timers, deadlines, turn_order, ship_transfer, sector_map, events, game_sessions, recap_drafts, highlights) and raises `services/errors.py` exceptions
- **Update models** subclass `UpdateSchema` with `table=` so explicit `null` on NOT NULL columns is a 422
- **Status calculation:** thresholds and the effective-status cascade live in `services/system_states.py` (also used by scenarios, tasks and assets); effective_status = min(own, every ancestor)
- **Scenarios** run through one engine (`services/scenario_engine.py`); rehearsal is a dry run of the same handlers. `wait` actions split a scenario into steps, each inside a savepoint: all of its actions apply or none do. `execute_scenario` checks every step and runs the first; `services/scenario_timeline.py` keeps the rest in memory (a restart drops them) and the deadline loop runs them on time. Its `lines` tell the GM what a step does, so a new action type appends one. `services/scenario_undo.py` keeps the old values of the fields each run changed (last 10 runs per ship, one record for all steps of a run); undoing one corrects the old values of runs that built on it. A new action type must call `_remember` before it writes, or the GM can't undo it
- **Deadlines:** `services/deadlines.py` checks once a second and runs what came due (timer scenarios, task expiry, and scenario steps, for which it wakes on the moment). Clients only display time; they never report that it ran out. Deadlines that passed while the server was off never change the ship
- **Turn order** (`services/turn_order.py`): who acts when, with no game rules. Players get no entries while turn mode is off, and never a hidden one. `next` and `previous` carry the turn that the GM's screen shows, so a double click moves one turn. On a player console `TurnTab` always asks for what players see, and lies over the console without moving it; the player's name is kept per device (`utils/turnOrder.ts`)
- **Game sessions** (`services/game_sessions.py`): one evening of play, at most one open per ship. The log keeps a session's events until its recap is shared, also the alerts that someone clears from the feed (`events.cleared`) and the messages that someone clears from the transmission console. An entry that the GM reveals belongs to the session of its reveal (`events.transmitted_at`), so change `transmitted` only through `events.set_transmitted`. Players see a session only after the GM shares its recap. `services/highlights.py` counts the facts under a recap once, when the session ends, from log entries that players could read. The recap editor keeps unsaved text in `sessionStorage`. The model list and the test of the AI connection are mutations, never queries: a live update refetches every query, and these call a server outside the app
- **Starter ships** (`services/starters.py`): a new install has no ship; the GM creates one from `starters/<name>/`, an unpacked ship export that goes through the normal import. To change a starter: create it, edit it in the app, export it, and unzip the export over its folder. Then restore its fixed IDs and file names if you want a small diff. No text but the ship's own row may hold the ship's name, because the GM can choose another
- **Recap drafts** (`services/recap_drafts.py`): an optional language model, set up by an admin (`/api/recap-settings`), drafts a recap that the GM edits. What it may read is decided by leaving text out of the request, so a new source gets its own switch, off by default. Every request is recorded before it is sent (`/api/recap-requests`); the API never returns the key
- **One-time effects** (finish a task, fire a timer) claim their row with a conditional `UPDATE`/`DELETE ... RETURNING` before applying consequences, so a double click applies them once
- **JSON columns:** SQLite stores as text — always `json.loads()` when reading

---

## 6) Project Structure

```
backend/app/
  api/            # Route handlers (one module per domain)
  models/         # Pydantic schemas (Base/Create/Update/Full)
  services/       # Business logic
  migrations/     # SQL migration files
  main.py         # App setup + router registration
  database.py     # Schema + connection + migrations
  starters/       # Ready-made ships (unpacked ship exports)

frontend/src/
  components/
    widgets/      # Widget renderers + widgetRegistry.ts + WidgetState
      config/     # One <Name>ConfigEditor.tsx per configurable widget (+ shared fields/FxFields)
    admin/        # GM authoring (modals, forms)
    layout/       # PlayerLayout, AdminLayout
    controls/     # Reusable controls
    ui/           # Base UI components
  pages/admin/    # Admin route-level views
  pages/PanelView.tsx  # Player panel renderer
  hooks/          # useShipData.ts, useMutations.ts
  contexts/       # ShipContext, RoleContext, ToastContext
  services/api.ts # Namespaced API client
  styles/index.css # Design tokens
  types/index.ts  # All TypeScript types (single source of truth)
```

---

## 7) Key Files

| File | Purpose |
|------|---------|
| `frontend/src/types/index.ts` | All TypeScript types |
| `frontend/src/components/widgets/widgetRegistry.ts` | Widget metadata, dimensions, ConfigEditor/defaultConfig/binding |
| `frontend/src/types/widget-configs.ts` | Per-widget config interfaces + `*_DEFAULTS` |
| `frontend/src/utils/status.ts` | `STATUS_META` (label/code/colour token/shape/order), `resolveStatusColor`, `getEffectiveStatus` |
| `frontend/src/services/api.ts` | API client (shipsApi, panelsApi, systemStatesApi, scenariosApi, tasksApi, eventsApi, assetsApi, turnOrderApi, cargoApi, cargoBaysApi, cargoCategoriesApi, cargoPlacementsApi, crewApi, contactsApi, sensorContactsApi, holomapApi, incidentsApi, sessionApi, gameSessionsApi, recapApi, uploadsApi, liveApi) |
| `frontend/src/hooks/useShipData.ts` | Data fetching hooks |
| `frontend/src/hooks/useMutations.ts` | Mutation hooks for CRUD |
| `frontend/src/styles/index.css` | Design tokens (colors, spacing, fonts, glows) |
| `backend/app/models/base.py` | Core enums (SystemStatus, StationGroup, Posture, Role, EventSeverity) |
| `backend/app/database.py` | SQLite schema, migrations |
| `backend/app/starters/` | Ready-made ships — update when adding features |

---

## 8) Frontend Patterns

- **Widget grid:** columns from `panel.grid_columns` (default 24), 17px rows with 16px gaps (33px per row); constants and `widgetsToLayout()` in `utils/panelGrid.ts` are shared by player view, editor and GM dashboards. Player view scales the grid down to fit instead of scrolling. 21 rows show at full size on a 1366×768 laptop; the editor warns when a player console is taller (`laptopOverflow()`)
- **Compact widgets:** a widget too detailed for a short box renders a compact view when its registry entry's `isCompact(instance)` says so (height in rows, no measuring, no setting). It opens the rest in `WidgetDialog` through `ExpandButton`. The widget's name is its largest label. See `AssetDisplayWidget.tsx`
- **Editor shows the real widget:** `WidgetRenderer` with `isEditing` renders the same widget players get, `inert`, so widgets have no edit-mode branch. Adding and configuring share `WidgetSettings` and show the unsaved draft in `WidgetPreview`; anything a GM sets before use belongs in the ConfigEditor, never in a button inside the widget's editor view. An unset `binding: 'system' | 'asset'` is marked "not linked" (`isUnlinked()`)
- **Long lists:** wrap the rows in `PagedList` (`components/widgets/PagedList.tsx`), never `overflow: auto`. It shows whole rows a page at a time and measures them itself; give it a `key` of the filter and sort order. `e2e/fit.spec.ts` fails when a demo console cuts off or scrolls anything
- **Smallest text** is `--font-size-xs` (11px); the root size is 14px, so `0.75rem` is already too small
- **Top strip:** `TopStrip.tsx` holds the turn order tab, alerts, timers and the GM's sound control above player consoles; its height is always reserved. Don't add fixed bars over a console
- **State:** React Query for server state (polling via `livePoll(ms)` as a fallback to the SSE stream), React Context for app state
- **API errors** are `ApiError` with `.status`; a 401 anywhere ends the session. Failed mutations raise a toast by themselves (`MutationErrorToasts`); opt out with your own `onError` or `meta: { errorShownInline: true }`
- **Clearing a field:** PATCH bodies are `Patch<T>`; send `null` to clear, because `undefined` is dropped and keeps the old value
- **CSS:** one `.css` per component, BEM-like naming (`.widget-name__element--variant`), status classes (`.status-optimal`), animation classes (`.pulse-critical`, `.flicker-degraded`, `.glitch`)
- **Design tokens** in `styles/index.css`: `--color-*`, `--space-*`, `--font-*`, `--glow-*`
- **Ship themes:** the GM picks a preset per ship (`ships.theme_preset`); `styles/themes.css` re-points the tokens under `html[data-theme]`. Structural theme rules target only the `hud-*` role classes, never a widget's own class names. Use tokens for every colour, font and radius (never hex literals) so widgets follow the theme; status colours are never themed
- **Ship condition:** `PlayerLayout` carries `.posture-{condition}`; `ConditionBand.css` re-points neutral and accent tokens for the whole console and adds the band and edge light. Status colours never change with condition. Labels live in `utils/posture.ts`
- **No colour literals outside token files:** colours are defined only in `styles/index.css` / `styles/themes.css`. Elsewhere use `var(--token)` and `color-mix(in srgb, var(--token) N%, transparent)` for transparency (`--color-shadow` / `--color-highlight` for neutral scrims and sheens, `--color-accent-*` for decorative colour). Canvas and SVG attributes use `tokenColor(token, alpha)` from `utils/color.ts`. `npm run lint` fails on hex/rgb/named colours in CSS. It also fails when two stylesheets give one `@keyframes` name different steps, because names are global. Only GM-picked colours stored as data (cargo, waypoints, markers) stay hex
- **Boot-up:** `BootSequence.tsx` covers the console when a player enters a ship; `utils/bootSequence.ts` holds when it plays, what it prints and the curve of the screen. It is only for entering: never replay it on a console switch, refresh or reconnect, and never for a GM or under reduced motion
- **Row and card buttons:** `ui/RowActions.tsx` for the buttons of a table row or card. Leave visible what the GM uses during play, or else Edit; the rest goes in its `menu`, dangerous actions last. It sets the buttons' height and gaps, so don't style them per page
- **Deck plans:** `shared/DeckPlan.tsx` draws a deck's picture for consoles and the editor. Its sheet has the picture's own proportions, and markers are percentages of that sheet, so never place one against the box around it
- **Dialogs:** `ref={useModalA11y(onClose)}` on the dialog element gives Escape, a focus trap and focus return; `ui/ModalFrame.tsx` wraps that for a dialog written inside a page
- **Fonts** are served by the app (`styles/fonts.css`), never from another site: a ship may run without internet
- **Panel CRUD** uses `panelsApi` directly (no mutation hooks in `useMutations.ts` for panels)

---

## 9) Engineering Standards

- State what files are changed/added, why, and how to verify
- Frontend: layout/editor separated from runtime renderers; widget config/editor separated from widget view
- Backend: routing separated from service logic; DB models separated from API DTOs
- Schema changes via migrations in `database.py`
- Start with simplest MVP; defer complexity behind clean contracts
- **Testing:** pytest + pytest-asyncio + httpx test client; 80% coverage threshold; one test file per API module in `backend/tests/`. Frontend logic in `utils/`: Vitest, `x.test.ts` next to `x.ts`. Playwright specs import `test` from `e2e/console.ts`, which skips the boot-up; `e2e/setup.ts` creates the demo ship they use

---

## 10) Common Tasks

**New widget:**
1. Config shape: add `XConfig` + `X_DEFAULTS` (`as const satisfies XConfig`) to `types/widget-configs.ts`.
2. Renderer: `components/widgets/XWidget.tsx` + `.css`. Read config with `getConfig<XConfig>(instance.config)` and fall back to `X_DEFAULTS` (never inline literals). Bound system: `useBoundSystem(instance, systemStates)`; status colours/labels/shapes from `utils/status.ts`. Loading/error/empty: `<WidgetState kind=… />`. Runtime edits from inside the widget: `onConfigChange({ changedKey })` — a partial patch, never `{ ...instance.config }`. Put the shared role classes next to your own so ship themes reach the widget: `hud-header`, `hud-title`, `hud-row` (+ `hud-row--state` when its edge colour shows state), `hud-chip`, `hud-count`, `hud-action`, `hud-tile` (+ `hud-tile--outlined`), e.g. `className="hud-row cargo-row"`.
3. Editor (only if configurable): `components/widgets/config/XConfigEditor.tsx` exporting `XConfigEditor({ config, onChange, bindings, onBindingsChange, systemStates }: WidgetConfigEditorProps<XConfig>)`. Merge `{ ...X_DEFAULTS, ...config }`, emit partial patches (`undefined` removes a key), build from `config/fields.tsx` (and `FxFields` for decorative effects). Export it from `config/index.ts`.
4. Register in `WIDGET_TYPES`: `Renderer`, `ConfigEditor: lazyEditor('XConfigEditor')`, `defaultConfig: X_DEFAULTS`, `binding: 'system' | 'optional-system'` if it reads `bindings.system_state_id`, `'asset'` if it reads `bindings.asset_id` (default `'none'`). New widgets start from `defaultConfig`; `WidgetSettings` shows the system picker from `binding`.
5. GM-only modals opened from a widget go through `components/widgets/lazyAdminModals.ts` and mount only while open.

**New data domain:** Types in `types/index.ts` → API namespace in `api.ts` → hooks in `useShipData.ts` + `useMutations.ts` → Pydantic models in `models/` → API router in `api/` → register in `main.py` → schema in `database.py`

**New admin page:** Create in `pages/admin/` → route in `App.tsx` → nav link in admin layout

**Schema change:** Update `database.py` SCHEMA → add migration in `apply_migrations()` → update Pydantic models → update TS types

---

## 11) Do Not Do

- Turn player UI into a generic dashboard
- Let widgets become snowflakes with bespoke state logic
- Couple widgets to each other directly
- Build a full VTT — stay focused on ship systems and immersion
- Introduce heavy infra (Postgres, message brokers) unless explicitly required

---

## 12) Libraries

**Frontend:** @tanstack/react-query, react-router-dom, react-grid-layout, @visx, @dnd-kit
**Backend:** FastAPI, aiosqlite, pydantic v2, pydantic-settings, pillow (uploads), httpx (recap drafts)

---

## 13) Priorities (When Uncertain)

1. Clear contracts (widgets, panels, state, events)
2. GM authoring power (panel builder + scenarios)
3. Player readability (status language + alerts)
4. Immersion polish (animations, transmissions, holomap)
5. Deployment simplicity (Unraid-ready containers)
