# Architecture decisions

## ADR-001 — Verified local MVP over non-runnable scaffold

Original specification preferred Next.js/React/Prisma/PostgreSQL. npm registry access was unavailable in the execution environment, so this release uses FastAPI, SQLAlchemy, Python worker and native JS to build a **runnable/testable MVP**. It is not presented as full compliance with the requested stack. Modules allow an eventual API-backed Next.js frontend migration.

## ADR-002 — Tenant ownership

Business data tables include `organization_id`; every authenticated endpoint gets organization from a hashed-session lookup and filters the query at its source. Assignment is checked against organization membership. SQL foreign keys are used; strengthening composite tenant foreign keys is a next step.

## ADR-003 — Sessions

Random opaque session tokens reside in HttpOnly SameSite=Lax cookies. Their SHA-256 hashes, not the raw token, are stored server-side. Mutating authenticated endpoints require a CSRF header read from `/api/me`. Passwords are hashed with PBKDF2-HMAC SHA-256 (500k iterations, 16-byte random salt). Secure cookies are controlled by `COOKIE_SECURE` (set to true with HTTPS).

## ADR-004 — Persistence

Local: SQLite on disk (`leadrescue.db`). Compose: PostgreSQL 16 with persistent volume. Version 003 uses `app/migrations.py` for non-destructive addition of `saved_replies` to version 002 databases; it snapshots existing SQLite files once and records `schema_migrations`. Future complex schema changes still require a full migration framework such as Alembic.

## ADR-005 — Messaging

Messages are `incoming`, `outgoing` or `note`. Only human outgoing messages contribute to `first_response_seconds`; notes do not. Live website channel cannot send replies without an integration. In demo, outbound replies are explicitly simulated; they are saved locally without network delivery.

## ADR-006 — External Telegram credentials

The bot token is encrypted using Fernet derived from an application secret, stored only in the server database, never sent back to the client. Each integration has a random Telegram webhook secret verified with constant-time comparison. Provider message IDs are deduplicated per conversation. Connecting to the live Telegram API requires public HTTPS and valid credentials; this has not been externally verified.

## ADR-007 — Notifications and scheduled work

Notification records carry deterministic `dedupe_key`. A 30-second worker finds overdue follow-ups and response targets, creating durable, idempotent records. Local launcher starts the worker in a thread; Compose starts one separate worker container. At larger scale, use a transactionally claimed queue and a shared rate limiter.

## ADR-008 — Isolated demo

Each visitor gets a randomly generated user and organization, populated with fictional `.test` email addresses. Demo communications are simulated only; reset deletes only demo-organization data. The worker processes demo records too, generating local alert state only.

## ADR-009 — Frontend

Dependency-light HTML + native JS renders all screens with server-fetched data and escapes interpolated user strings. CSS provides desktop-first, responsive light/dark themes. Chromium rendered the application HTML/CSS/JS in an offline Playwright harness with actual FastAPI TestClient responses; checked dashboard, replies, inbox and narrow viewport without errors. Direct localhost browser navigation is blocked by environment policy, so full network E2E is not verified.

## Security caveats

Production still needs CSP and full HTTPS configuration, audit of CSRF/login workflows, database backups, retention/access controls, database composite tenant constraints, account deletion and request limiting outside a single process.

## ADR-010 — Shared response templates and privileges (003)

Saved replies belong to one organization and have a unique title per organization. All members can read; managers and above can maintain. Templates do not send messages: client-side substitution only inserts permitted variables in the editor for human approval. Role changes can only be made by the current organization's owner, cannot demote that owner, and take effect immediately because API calls re-query memberships.

## v005 frontend integration

The 005 release adds two versioned static assets loaded **after** the existing 004 workspace assets: `v005.css`, `v005.js`. The new JavaScript overrides selected global view functions (`dashboardView`, `leadsView`, `leadTable`, `inboxView`, `renderInboxItems`, `pipelineView`) and decorates `loadChat`, while reusing existing backend API, CSRF handling and event handlers. New controls use delegated events; some legacy actions continue to be handled by `app.js` directly. There is no database migration for 005. Avoid introducing duplicate listeners if future releases refactor the legacy scripts; the next migration should consolidate these functions into modules rather than stacking multiple indefinite overrides.


## v006 frontend and workload management

- `workspace.html` uses horizontal primary navigation, with legacy sidebar as a drawer for all modules.
- `v006.css` and `v006.js` load after 005 assets and override the Dashboard renderer and charts only, keeping original API.
- `v006.js` decorates the Leads view with a manager-only assignment UI. Security is enforced again in `POST /api/leads/auto-assign` (Manager+).
- Assignment selects only unassigned, not-won/lost/archived leads in the active organization, choosing least active workload or round-robin. Uses same SQLAlchemy models and schema as 005. There is a known concurrency limitation without a database-level lock for distributed workers.
- Analytics in the redesigned dashboard use actual backend by_stage/by_source counts, never fabricated time-series or engagement values.
- Client-only scroll in Inbox and natural scrolling elsewhere mitigate previously clipped text.

## v007: Availability, real workload, and safe upgrades

- Schema revision 4 adds `Membership.assignment_enabled` with a portable SQL BOOLEAN default; `ensure_schema` checks actual column existence so a partially upgraded legacy database does not silently skip addition. SQLite creates one pre007 snapshot before alteration.
- Availability applies to *automatic* assignment only. Manager+ can set eligibility of teammates, agents can pause their own participation. Viewers cannot be assignees.
- `GET /api/team/workload` calculates values from organization-scoped Leads, Conversations, and pending FollowUps on every request; historical first-response averages are attributed by current conversation owner (not always the actual responder), prominently labeled in UI.
- `POST /api/notifications/read-all` mutates only the current authenticated user and active organization, with existing CSRF enforcement.
- UI 007 assets are loaded after 006, preserving prior functions but continuing the legacy layered overrides; modularization remains a priority.
- Race safety for concurrent round-robin requests is still **not** guaranteed; no distributed queue or transactional assignment lease is implemented.

## ADR-011 — Shared SLA calendar (008)

- `Organization` stores `working_hours_enabled` (default false), `working_days` (0=Monday), `workday_start` and `workday_end` in local business time, and its existing IANA `timezone`.
- `app/sla.py` converts scheduled local business intervals to UTC instants. Date arithmetic uses `zoneinfo` so daylight-saving changes do not rely on a fixed offset. Clock minutes outside configured intervals are paused. A daily shift must be >=60 minutes; holidays, individualized shifts, and overnight shifts are outside current scope.
- Inbox, dashboard, Team workload and worker all call the same function; the deadline in the Inbox API is an explicit UTC ISO timestamp. A comparison of `first_response_seconds` with the resulting first-inbound deadline gives policy-specific historical target compliance.
- Editing the calendar recomputes historic SLA percentages under **current** policy (not policy at the event's date). Notifications already emitted are not revoked. Store SLA policy snapshots if historical reporting will require immutable contract interpretation.
- Schema migration revision 5 is additive, with a `pre008` SQLite snapshot before modifying an existing organization table. The migration is not a full Alembic replacement.

## ADR-012 — Audit history enrichment (008)

- `GET /api/activity` preserves its array response and adds `actor_name`, `lead_name`, limit, offset, category, and text matching on event/detail. Scope is enforced before enriching leads; a cross-organization record does not become visible through the audit endpoint.
- The interface filters the most recent 100 records locally. Clients can page through older records via the API. Audit rows are not cryptographically tamper-evident and still need retention/access review before commercial deployment.


## Frontend 009 colour system
`app/static/v009.css` is the final stylesheet imported after versions 005–008 and supplies navy/amber/ice theme tokens and high-specificity overrides. `app/static/v009.js` replaces only data visualisation and Operations Center presentation using actual `/api/dashboard` metrics. No schema revision and no new external dependencies were introduced. The override chain is a known maintenance risk and should be consolidated in the next release.

## ADR-014 — v011 notification idempotency and tenant-isolated worker

The earlier preflight `SELECT` + `db.add` notification path allowed duplicate-key races across independent transactions. The new `app/notification_engine.py` uses database-enforced `ON CONFLICT DO NOTHING` inserts for the globally unique `Notification.dedupe_key` and `(rule_id, entity_id)` for automation claims. Claims precede their effects and share the caller's transaction; rollback releases the claim for retry. Both `/api/jobs/tick` and `worker.tick_detail()` use the same organization-scoped processing service. The worker commits independently per organization so a corrupted tenant does not block others. No new tables or schema migration are required.

## ADR-015 — v011 deterministic browser assets

`workspace.bundle.js` and `workspace.bundle.css` are generated via `scripts/build_frontend.py` from six original JavaScript and CSS sources in original order. `workspace.html` loads only these two. The original global functions and their overrides still exist in the source and bundle; bundling reduces requests and makes the runtime source list explicit, **but it is not a full modular rewrite**. Source and generated bundles are retained in git for deterministic no-npm builds and `--check` guards against stale assets.
