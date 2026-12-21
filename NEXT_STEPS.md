# NEXT_STEPS — after LeadRescue_011

1. Replace global JavaScript renderer overrides with genuine ES modules while preserving the tested behavior and accessible keyboard paths.
2. Add broader optional browser E2E coverage: client assignment, Pipeline drag/select, saved replies, notifications, settings and mobile interactions.
3. Verify Windows 11 launch and DPI 100% / 125% in Edge and Firefox; handle browser-specific rendering defects.
4. Test worker and unique conflicts against real PostgreSQL/Docker with concurrent transactions, then add production-safe job claiming/monitoring and operational metrics.
5. Implement notification escalation preferences, holidays, overnight schedules, and time-policy versioning.
6. Security/retention audit, real backup/restore workflow, HTTPS deployment and authorized Telegram credentials testing before commercial release.
