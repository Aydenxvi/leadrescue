# LeadRescue 011

In the inbox, a private note and a reply to a customer have different effects on the response timer. The API and background worker also have to agree on which overdue alerts have already been sent.

- [The notification engine](app/notification_engine.py) saves the alert and its rule execution together.
- [Worker tests](tests/test_v011.py) run overlapping checks, retry a failed transaction and verify that one organization's failure does not block another.
- [The frontend builder](scripts/build_frontend.py) produces a single JavaScript bundle and a stylesheet. Version 011 keeps database schema revision 6.

[The first GitHub run](https://github.com/Aydenxvi/leadrescue/actions/runs/50875172578) passed 58 tests with SQLite and checked that the bundled frontend matched its sources.

The next checks are simultaneous PostgreSQL workers, live Telegram delivery and the Windows launcher. The [task list](NEXT_STEPS.md) also covers the frontend cleanup.
