# Changelog

## LeadRescue_001 — 2026-11-11

### Added

- Initial FastAPI/SQLAlchemy server with normalized organization-owned entities.
- Registration/login/logout, membership roles, invitations, session and CSRF protection.
- Lead capture, tenant-scoped management, CSV import preview/dedup and CSV export.
- Shared Inbox and demo conversations, status transitions, assignments and human response timing.
- Follow-up tasks, scheduled notifications and basic rules.
- Telegram webhook receive and authorized sending integration code (external verification pending).
- Tenant-isolated sample demo with 12 contacts, 11 conversations and reset.
- Landing and responsive management interface, themes and visual dashboard.
- Windows launcher, local reminder thread, Docker Compose PostgreSQL and worker.
- Eleven automated integration tests (11/11 passed locally).
- Added setup notes and a development roadmap.

### Known limitations

See `PROGRESS.md`, `ROADMAP.md` and `README.md`.


## 002 — Windows launcher port conflict fix
- Automatically select a free local port from 8000 to 8010.
- Open the correct URL only after a responding local server is detected.
- Optional `LEADRESCUE_PORT` override.
- No application or database schema changes.

## 003 — Shared replies, team roles and upgrade-safe SQLite

- Added `saved_replies` database table and tenant-scoped CRUD with Manager+ write rights.
- New Saved Replies workspace; Inbox template insertion with approved placeholders and human confirmation.
- Owner-only team role editing with server-side permission enforcement.
- Follow-up reschedule, cancellation, editable details; invalid datetime now returns 400 rather than server error.
- Mobile/keyboard pipeline stage selector for every Kanban card.
- New `app/migrations.py`: version journal, non-destructive table upgrade, one-time SQLite `pre003` snapshot.
- Three seeded shared reply templates in isolated demo sessions; demo reset cleans them.
- Five new tests (16 total passed) and offline Chromium visual QA with real API TestClient bridge.
- Updated documentation and migration guidance for Windows users.

## 004 — Auralis-inspired workspace refresh

- Reworked the workspace shell to match the provided premium SaaS reference more closely: softer neutral canvas, emerald accent, glassy container framing and cleaner typography.
- Redesigned the dashboard with a large overview chart block, source distribution donut, refined KPI cards, client summary cards and a dark panel of shortcuts.
- Restyled topbar, sidebar, tables, Inbox shell, Saved Replies cards and Kanban columns for a more cohesive visual system.
- Preserved backend/API behavior and database compatibility with 003; this is a UI/UX-forward release.
- JavaScript syntax rechecked after the dashboard refactor.

## 005 — Leads, Inbox, Pipeline visual & workflow release (2026-11-11)

- Added `app/static/v005.js` and `v005.css` with a modular premium design extension.
- Redesigned lead directory with functional stage/priority filters, sorting, free-text lookup and server-persisted inline assignment.
- Redesigned Inbox with real state totals, overdue/unassigned filtering, clearer message list, compact contact profile and mobile profile access.
- Redesigned Kanban with totals derived from actual lead records, search/priority filtering, accessible stage selectors and persistent card moves.
- Removed fake engagement numbers and mislabeled retention rate from dashboard; retained real conversion rate.
- Replaced the inactive input with links to leads, conversations and follow-ups.
- Activated global search with Enter plus keyboard shortcuts.
- Visual QA: Chromium with backend TestClient bridge; no JS errors, 390px mobile width no page overflow.
- Added three 005 tests: static assets, persisted assignment, grounded dashboard figures. 19 tests passing in total.
- No server API or DB schema breaking changes; migrate from 004 by copying `.env` + `leadrescue.db`.

## 006 — Auralis-style layout correction and manual team distribution (2026-11-11)

- Replaced persistent desktop sidebar with Auralis-inspired horizontal tabs; sidebar opens on demand for remaining sections.
- Moved dashboard content upward and rebuilt charts + source gauge + KPIs + recent clients + operations into a compact two-column composition.
- Charts retain actual lead stage/source values; no synthetic engagement numbers.
- Reworked desktop Inbox height and internal scroll to keep the reply composer accessible.
- Responsive mobile scroll without horizontal overflow; dark theme adjustments.
- Added manager-authorized `/api/leads/auto-assign` with `least_open` and `round_robin` strategies, activity history, open/unassigned lead selection, and organization isolation.
- 4 new API/static tests; 23 total passed. Offline Chromium layout QA via TestClient bridge.

## 007 — Workload analytics, availability, notification management (2026-11-11)

- Additive migration revision 4: `memberships.assignment_enabled`, automatic SQLite pre007 backup, preservation of v006 rows.
- Team workload API using actual open leads, conversations, response SLA and follow-ups; self/manager assignment availability controls.
- Auto-assign excludes unavailable members; manual and automatic lead assignments synchronize unowned/conventionally inherited conversation ownership.
- Tenant-safe unread notification filter and mark-all-read API; improved bell badge on every screen.
- Viewer cannot become an assignee; invalid SLA settings yield 400, not 500.
- Demo has 3 fictional colleagues in addition to its owner; reset reenables auto-assignment for eligible team members.
- Responsive Team and notification UIs plus text clipping fixes in laptop/mobile viewports.
- 33 tests passed; Chromium render QA used real API fixture snapshots without direct localhost network access.

## 008 — Business-hours SLA and audit trail (2026-11-28)

- Shared `app/sla.py` for response deadline calculation across Inbox, dashboard, team workload, authenticated job tick and background worker.
- Optional organization working schedule: timezone, Mon–Sun selection, open/close; 24/7 mode retained as default for upgrades.
- Deadline uses IANA timezone conversion and accounts for daylight-saving transitions, with an explicit no-overnight/no-holiday constraint.
- Actual first-response SLA metrics calculated against the configured deadline rather than a naïve wall-clock duration.
- Tenant-scoped audit list now includes actor names, lead names, filtering and pagination.
- Settings and audit interfaces added; Inbox shows the actual SLA due time.
- Fixed a real front-end defect where the legacy settings renderer attached an event to a missing form element.
- Schema revision 5 adds four organization columns, safeguards existing records and backs up SQLite before upgrading.
- Added `tzdata` for Windows compatibility; 9 new automated tests bring total to 42 passing.
- Offline Chromium QA with real TestClient data for desktop and 390px mobile; interactive settings save persisted correctly.

## 009 — Navy / Amber / Ice visual identity (2026-11-28)

- Replaced the monochromatic forest-green workspace identity with a complete navy/amber/ice palette and consistent dark-mode equivalents.
- Recolored key interactions, cards, statuses, tables, Inbox, Pipeline, team workload, notifications, SLA settings and audit.
- Implemented a true multicolor source-distribution ring across all acquisition channels (aggregated Other after the first four for 6+).
- Implemented stage-specific chart colors without synthetic metrics and labeled data as a saved snapshot, not live-streamed telemetry.
- Clarified where the Operations Center gets its data.
- Preserved v008 database and API contracts; updated FastAPI app version metadata to 0.9.0.
- 4 additional tests for assets, palette, data-driven/escaped chart output and API, bringing total to 46 passing.
- Chromium screenshot QA of desktop light/dark, Inbox, Leads and 390px dashboard via an offline TestClient bridge.

## 011 — 2026-11-28 — Idempotent notification engine and frontend bundle

- Extracted `app/notification_engine.py` shared by the API and worker.
- Notification and automation execution keys use atomic SQLite/PostgreSQL insert-on-conflict rather than preflight SELECTs.
- Isolated background work per organization; one failing tenant no longer halts the entire batch.
- Preserved `worker.tick()` integer return; exposed `tick_detail()` for operations metrics.
- Added deterministic `scripts/build_frontend.py` and swapped 12 browser asset requests for two bundles.
- Kept original source layers (layered function overrides remain a known refactor task).
- Added regression tests for rollback/retry, duplicate alerts, concurrent worker ticks, per-tenant failure isolation and bundle integrity.
- Checked Dashboard, Inbox reply persistence, Clients, Team and mobile width with offline Chromium and real API TestClient.
- No schema revision or breaking API change; all persisted 010 data remains compatible.
