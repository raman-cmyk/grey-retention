# Audience connection and sync status

Status: review. Branch: `codex/audience-sync-status-20261216`.

A workspace recorded as live and connected could show sample audiences and a connection prompt. Audiences selected the global fake adapter before checking the workspace connection, and its page skipped the live refresh under that same setting. The campaign planner's missing-segment recovery also depended on draft-writing enablement and attempted the worker-only credential command with a member client.

Read-only production diagnosis confirmed a live connected workspace with active saved credentials, no customer-insights snapshot or active/failed read, and an incomplete history read with no cached audiences. Segment and list reads had not completed. Database grants confirm members cannot execute the key-reading command and workers can. These observations do not establish that a segment is absent from the provider; no live credential was displayed or provider account changed.

The repair checks the saved workspace connection first, schedules its existing leased insights read independently of global adapter mode, and retries recoverable read failures. Only expired connections or a confirmed bad-key read offer reconnect. Explicit sample connections and local demos retain labelled samples. The planner's bounded GET recovery uses a lazy worker client after owner authorization, independently of draft-writing switches, while current sources and setup ownership remain member-scoped. It retains exact eligible segment identities and rejects partial, inactive, excluded or fabricated audiences. Cached segment completeness is checked separately from scheduled-campaign audience completeness. History reads now fetch segments and lists before slower campaign content and reporting can exhaust their time budget. The setup prompt directs missing audience data to a sync check without asserting that a particular segment is absent.

No schema, dependency, prompt, model, provider setting or write-lock change. No paid model run, message, reconnect, production mutation or deployment was performed.

Verification:

- Full unit attempt: 7,608 passed and 43 gated skips; five suites could not import the separate Figma worker dependency before its installation.
- After installing that worker's existing npm lockfile dependencies, all five suites passed in the final focused run: 892 passed, eight gated skips, covering audiences, connections, campaign setup, reference campaigns, history, Home and the Figma worker. This also verifies the final authorization and cache-completeness follow-ups.
- TypeScript, production webpack build, touched-file ESLint and formatting, and whitespace checks passed.
- Production read-only SQL confirmed connection/sync records and member/worker credential-command grants. No new migration requires database application.

Next consumer: release review. Deploy after explicit authorization under `AGENTS.md`, then open Audiences and verify a completed live read or an actionable recorded failure. Confirm that campaign setup can resolve the real engaged segment. Do not create or substitute an audience merely because a cache is missing.
