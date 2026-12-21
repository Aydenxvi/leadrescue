# Development notes

Keep the demo isolated from real customers. A demo reply must never call a provider.
Scope queries to the current organization and check permissions on the server.

## Changing the inbox

Internal notes and automatic acknowledgements do not count as human replies.
Test changes to business hours across weekends and daylight saving transitions.
A bulk assignment preview can become stale, so check availability again while holding the organization lock.

## Running locally

Use a fresh checkout and disposable SQLite database for tests. The fixtures recreate tables.
After changing a JavaScript or CSS layer, run `python scripts/build_frontend.py`.
Edit the source layers, keep their load order, and commit both generated bundles.
Keep credentials, session data, SQLite files and backups outside version control.
