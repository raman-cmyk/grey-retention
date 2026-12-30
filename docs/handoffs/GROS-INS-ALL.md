# GROS-INS-ALL — Browse every Exemplary brand

Status: in progress. Owner request: make Competitors show all Observer-approved Exemplary brands, with automatic intake continuing.

Owned paths: features/inspiration/exemplary-read.ts and its tests; features/inspiration/read-model.ts, screen.tsx, browse-filters.tsx and affected tests; docs/PROJECT_TODOS.md; this handoff.

Contract: add an Exemplary collection as the default Competitors view. Following remains a separate preference and retains its existing limits. Shared references require a session-authorized workspace profile, same real/sample kind, current Observer approval and original provenance, and exclusion of hidden brands and removed emails. No RLS, schema, credentials, AI prompts or scheduler changes planned.

Live read-only evidence: the collector schedule is active every five minutes; five recent cron invocations succeeded and the mailbox has a recent successful poll with no error or pause. Cron invocation success alone is not an HTTP success guarantee; the mailbox poll verifies the worker reached collection.

Validation and release evidence pending.
