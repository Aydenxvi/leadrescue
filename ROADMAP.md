# ROADMAP

Checkboxes reflect actual implementation; partial features have explicit notes.

## Phase 1 — Foundation

- [x] Initialize codebase, server, configuration, repository instructions
- [x] SQL database model and local SQLite start
- [x] Password auth, sessions, CSRF, organizations, membership roles
- [x] Design system and landing/workspace navigation
- [ ] Prisma + Next.js migration (original target stack)
- [x] Additive v002 → v003 SQLite schema upgrade with backup and version ledger
- [ ] Production-grade managed migrations for future complex upgrades

## Phase 2 — Working Lead MVP

- [x] Tenant-scoped lead CRUD (create, read, update; archiving by stage)
- [x] Manual creation and public website capture
- [x] Persistent shared inbox, internal notes, simulated demo replies
- [x] Lead assignments and follow-ups
- [x] Measured first responses and overdue dashboard
- [ ] Authorization matrix tests for every action/role combination

## Phase 3 — Collaboration

- [x] Invitations through shareable links
- [x] Pipeline Kanban with drag-and-drop
- [x] Activity history API and view
- [x] Manager-triggered round-robin/least-open assignment (single-worker; not continuously automated)
- [x] Saved replies CRUD, templates in Inbox, owner-controlled member role editing
- [x] Per-user auto-assignment participation and live workload view
- [ ] Remaining team administration (removal), configurable pipeline
- [ ] Contact deduplication review/merge screen

## Phase 4 — Notification and automation

- [x] Persisted, deduplicated in-app reminders
- [x] Worker loop and missed response notifications
- [x] Basic internal rule builder + internal actions
- [x] Notification unread filter + bulk read actions
- [ ] Business-hours SLA and escalation hierarchy
- [ ] Rule engine condition builder, execution history UI
- [ ] Reliable distributed job queue with concurrency control

## Phase 5 — Integrations and analytics

- [x] Telegram Bot webhook + outbound implementation (unit/integration verification only, external live not yet tested)
- [x] CSV preview/import, duplicate detection, export
- [x] Operational analytics calculated from stored records
- [ ] Official live Telegram verification and integration health status
- [ ] Email and WhatsApp Business adapters
- [ ] Extended segmentation, charts, reporting/export

## Phase 6 — Professional release

- [x] Isolated private demo with reset
- [x] Responsive UI implementation and theme toggle
- [x] Automated API integration tests
- [x] Offline Chromium UI rendering test (real TestClient API bridge, mobile 390px)
- [ ] Full networked browser/Windows visual and mobile testing
- [ ] Localization EN/RU/TR
- [ ] Account deletion, DSAR workflows, retention/privacy policy
- [ ] Scalability testing, backup/restore drills, security audit
- [ ] Deployment validation with PostgreSQL and HTTPS
- [ ] Subscription system after core stability

## Overall

Only a tested **MVP**. Not at Definition of Done for the complete user specification.

## Milestone 005 — completed

- [x] Premium visual overhaul of CRM leads, inbox and pipeline.
- [x] Server-backed assignment actions and filtering in the lead directory.
- [x] Pipeline search/filter and better responsive presentation.
- [x] Global search opens populated lead directory.
- [x] Show actual conversion numbers and shortcuts to the filtered lists.
- [x] Regression and browser-bridge validation (19 tests + Chromium walkthrough).
- [ ] Real Windows and Docker/PostgreSQL end-to-end acceptance tests.
- [ ] Automatic assignment policy engine and escalation upgrades — see `NEXT_STEPS.md`.

## Milestone 007 — completed

- [x] Team workload API and accessible workspace cards (active leads, reply backlog, pending follow-ups).
- [x] Persisted assignment availability, manager/self controls, v006 migration with safety copy.
- [x] Notifications All/Unread and bulk mark-read with scoped backend authorization.
- [x] Ownership sync, viewer assignment protection, invalid SLA value handling.
- [x] Three demo colleagues and mobile layout corrections.
- [x] 33 integration tests + isolated Chromium screenshot review.
- [ ] Full Windows network acceptance test and concurrency-safe assignment lock.

## Version 008, 2026-11-28

- [x] Shared response SLA clock across API and worker
- [x] Optional workweek schedule with IANA time zone and DST tests
- [x] Display due deadlines in Inbox
- [x] Audit trail enriched with actual actor/lead attribution
- [x] Additive SQLite migration with pre008 backup
- [x] Fix Settings view binding error and verify responsiveness
- [ ] Historical per-event SLA contract snapshots
- [ ] Overnight shifts and official holidays
- [ ] Distributed worker locking and round-robin cursor
- [ ] Browser network E2E and production deployment checks


## 009 visual identity — completed
- [x] Replace green monochrome with differentiated navy/amber/ice visual system.
- [x] Update dashboard charts to multicolor real data and readable legend.
- [x] Update dark theme, focus states, status badges and responsive views.
- [x] Preserve 008 backend/data compatibility and run release QA (46 tests).
- [ ] Modularize legacy frontend overrides and test direct-network end-to-end.


## 011 completed (2026-11-28)

- [x] Share one overdue-processing implementation between API and worker.
- [x] Atomic database-level deduplication for notifications and rule executions.
- [x] Isolate worker failure by organization and retain prior tick() API contract.
- [x] Compile existing versioned CSS/JS layers into two deterministic runtime assets.
- [x] Add regression and offline Chromium smoke checks.
- [ ] Remove global JavaScript override architecture (planned 012+).
- [ ] Validate PostgreSQL, Windows, live Telegram and distributed queue behavior.
