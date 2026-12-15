# CAMP-LIFECYCLE-001

Owner authorized pushing the existing campaign backend and continuing its remaining delivery behavior. This work extends PR #838; it does not deploy or enable live provider writes.

## Implemented

- Provider-confirmed pullback for reference campaigns and existing generated emails. A revert request is saved before one provider mutation. A lost response becomes read-only reconciliation, never an automatic resend. Editing unlocks only after the same provider campaign reports draft. A sending/sent/foreign campaign never becomes an editable draft by assumption.
- Workspace manual, autopilot and paused modes, revision checked and owner controlled. Enabling autopilot requires a separate explicit UI action. Autopilot queues completed, saved drafts through current brand, approved offer, audience, frequency, overlap, links and remote-edit checks. It does not generate new content, consume AI or bypass the global write lock. Individual pullbacks retain an automation hold; global pause can resume eligible drafts later.
- Durable delivery jobs for generated emails, with immutable source/provider snapshots, leases, persisted mutation intent, current-mode checks immediately before submitting a schedule, and a separate explicit owner reschedule time in the store timezone.
- Pause stops new claims/schedules and queues confirmed schedules for pullback. Interrupted provider calls remain visibly pending until read back; pause is not represented as instant remote cancellation. The existing authorized internal sweep continues persisted work.
- Calendar status prioritizes confirmed sent records, then newer local delivery states, over a stale provider sync. Pullback and uncertain state have specific labels.
- Migrations `20261215170000_campaign_pullback.sql` and `20261215180000_campaign_delivery_control.sql` follow setup migration `20261215160000`; recheck main's migration allocation at merge. Private reads use RLS; browser writes use owner revision-checked commands; privileged claims and progress are service-only.

## Verification

Focused campaign/reference/provider regression: 619 passed, 8 gated skips. Isolated PostgreSQL smoke: 45 assertions, including mode CAS, tenant/role denial, revoke-before-write, paused claims, resume, pullback and cross-source day reservations. A dedicated hosted pgTAP suite additionally checks RLS and command grants. Standalone TypeScript passed after the worker-test type fix. Full suite/build and hosted checks are being collected before release.

The PostgreSQL smoke uses actual prerequisite table DDL in PGlite with a narrow auth fixture; it is not proof of the complete Supabase graph. No migration, live provider mutation, paid AI call or customer message was performed by these tests.

## Remaining

SMS is still planned-only: it needs its own consent, sender, quiet-hour and delivery implementation. Email engagement is never treated as SMS consent. Authenticated full-graph database/browser checks and workspace acceptance precede release. Existing UI/edit/download/results workflows are reused; this does not claim all 24 reference artboards are rebuilt pixel-for-pixel.
