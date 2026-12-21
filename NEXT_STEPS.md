# Next steps

1. Move the inbox renderer into its own module. Cover assignment, saved replies and the keyboard path with browser tests before changing the load order.
2. Run the same overdue-notification scenario with two workers on PostgreSQL. Check conflict handling and retries if one worker stops mid-transaction.
3. Check the Windows launcher and scaling at 100% and 125%. Try the inbox on a narrow screen with the keyboard open.
4. Add tests for holidays, overnight shifts and escalation preferences.
5. Test Telegram with a dedicated account, run a restore drill and review HTTPS and retention settings before storing any real customer information.
