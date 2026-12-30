# GROS-INS-ALL — Browse every Exemplary brand

Status: implementation complete; PR #1176, release pending required checks and owner deployment approval. Owner request: make Competitors show all Observer-approved Exemplary brands, with automatic intake continuing.

Owned paths: features/inspiration/exemplary-read.ts and its tests; features/inspiration/read-model.ts, screen.tsx, browse-filters.tsx and affected tests; tests/e2e/inspirations.spec.ts and scheduled-sweep.spec.ts; docs/PROJECT_TODOS.md; this handoff.

Contract: add an Exemplary collection as the default Competitors view. Following remains a separate preference and retains its existing limits. Shared references require a session-authorized workspace profile, same real/sample kind, current Observer approval and original provenance, and exclusion of hidden brands and removed emails. No RLS, schema, credentials, AI prompts or scheduler changes planned.

Live read-only evidence: the collector schedule is active every five minutes; five recent cron invocations succeeded and the mailbox has a recent successful poll with no error or pause. Cron invocation success alone is not an HTTP success guarantee; the mailbox poll verifies the worker reached collection.

Validation: 146 focused Inspiration tests passed, including real/sample isolation, current approval and withdrawal, hidden/unrated/private-source exclusion, metadata pagination beyond 500 emails, default view, filters and source outage. Changed-file lint and formatting pass. Browser journeys preserve explicit followed-brand behavior and add a new workspace browsing shared references without follows. A broad local run overlapped build/typecheck, exhausted memory and produced unrelated timing failures; that run is invalid as release evidence. Hosted checks and an isolated typecheck are pending.

No migration, RLS change, credential change, paid inference, mail send or new scheduler. The existing automatic collector remains active. Only approved shared-inbox references are read; private tenant uploads are not part of this collection. Use-design authorization and follow limits are unchanged.
