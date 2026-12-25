# Independent inbox collection timer

The GitHub schedule can leave long gaps between inbox polls. Production now arms a fixed five-minute Postgres cron job calling the existing count-only intake endpoint. The current Sheet approval, read-only Gmail access, bounded poll, mailbox lease, stable original IDs and deduplication stay unchanged. No AI or outbound email runs in this lane.

Blank duplicate rows newly added to the signup queue no longer erase a current explicit Exemplary review of that domain. Blank rows alone never approve anything. Clearing the only Exemplary review still withdraws approval, and conflicting explicit lower ratings still fail closed.

Each timer tick generates a random token valid for two minutes. Only its hash is stored in a private RLS-enabled table. The service-only verification RPC atomically consumes it before Gmail access; replay and expiry fail closed. The endpoint's existing shared cron authorization remains a fallback. Production alone arms the schedule; preview and development do not.

The first CLI-generated migration installs the timer extensions and a dormant setup function. The next forward migration removes that setup's secret parameter before activation: older hosted pg_net versions retain platform-owned queue grants, so the final implementation never puts the shared server secret or mailbox credentials into the HTTP queue. The private dispatcher has a fixed destination and no client grant. Setup and token verification are service-only, with a fixed search path and no user-controlled SQL, URL, or interval.

Both migrations were applied before the application change. Seventeen transactional database checks passed, including service-only grants, singleton timer setup, token privacy, one-use consumption and expiry. The transaction rolled back so test tokens and schedules were never activated. Security advisors report no new warnings; the private token table intentionally has RLS and no client policies. The timer helper and endpoint tests pass alongside the inbox suites.

Deployment verification must arm production once, observe a scheduled HTTP 200 and successful inbox poll without manual dispatch, then drain historical approved mail until the collector reports more=false. GitHub remains a duplicate-safe fallback.
