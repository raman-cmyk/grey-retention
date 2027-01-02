# INB-EXTRA

In progress. Add one optional Gmail collector for Observer-approved historical and incoming newsletters. Owned paths are features/inbox/{config,observer-transport,observer-access,observer.test}.ts and lib/env/server.ts. No schema changes. Existing credentials, review gates and UID ranges stay in place.

Implemented in branch. Configure INBOX_EXTRA_IMAP_USER and INBOX_EXTRA_IMAP_APP_PASSWORD together in production only. The optional collector uses existing read-only Observer discovery without a date cutoff. Rotate mailbox order during backfill, reserve a separate UID range and recheck brand approval before fetch and display. GROS reads the Sheet. Writing review rows is a separate Observer integration.

Local checks against refreshed inbox sources in a partial checkout passed (40 focused tests, lint, typecheck before the final rotation adjustment). Full current-tree checks and live Google authentication, setup and scan reconciliation remain pending.
