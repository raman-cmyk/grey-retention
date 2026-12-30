# GROS-INS-ALL — Browse every Exemplary brand

> Superseded on 30 December 2026 by [GROS-INS-013](GROS-INS-013.md): the owner asked to show only his connected competitors, so this collection and its tab are removed.

Status: implementation complete; PR #1176, owner authorized merge and deployment on 30 December 2026 after checks pass; browser acceptance is running. Owner request: make Competitors show all Observer-approved Exemplary brands, with automatic intake continuing.

Owned paths: features/inspiration/exemplary-read.ts and its tests; features/inspiration/read-model.ts, screen.tsx, browse-filters.tsx and affected tests; tests/e2e/inspirations.spec.ts and scheduled-sweep.spec.ts, campaigns.spec.ts and first-draft.spec.ts; docs/PROJECT_TODOS.md; this handoff.

Contract: add an Exemplary collection as the default Competitors view. Following remains a separate preference and retains its existing limits. Shared references require a session-authorized workspace profile, same real/sample kind, current Observer approval and original provenance, and exclusion of hidden brands and removed emails. No RLS, schema, credentials, AI prompts or scheduler changes planned.

Live read-only evidence: the collector schedule is active every five minutes; five recent cron invocations succeeded and the mailbox has a recent successful poll with no error or pause. Cron invocation success alone is not an HTTP success guarantee; the mailbox poll verifies the worker reached collection.

Validation: 146 focused Inspiration tests passed, including real/sample isolation, current approval and withdrawal, hidden/unrated/private-source exclusion, metadata pagination beyond 500 emails, default view, filters and source outage. Changed-file lint and formatting pass. Browser journeys preserve explicit followed-brand behavior and add a new workspace browsing shared references without follows. A broad local run overlapped build/typecheck, exhausted memory and produced unrelated timing failures; that run is invalid as release evidence. The isolated typecheck passes. Hosted CI run 52746826938 passes: format, lint, TypeScript, both full-unit shards, production build and verify. Vercel preview d290f141 is Ready. Browser acceptance identified old campaign handoff tests opening the former followed-only default. Those journeys now select Your competitors explicitly; the new shared-collection journey creates a known synthetic brand profile before browsing without follows. Final browser acceptance and merge remain pending. Final production acceptance will compare the complete client collection against the approved admin inbox and confirm a new automatic poll without clicking Sync now.

No migration, RLS change, credential change, paid inference, mail send or new scheduler. The existing automatic collector remains active. Only approved shared-inbox references are read; private tenant uploads are not part of this collection. Use-design authorization and follow limits are unchanged.
