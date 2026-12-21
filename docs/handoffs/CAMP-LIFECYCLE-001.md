# CAMP-LIFECYCLE-001

Owner authorized pushing the existing campaign backend and continuing its remaining delivery behavior. This work extends PR #838; it does not deploy or enable live provider writes.

## Implemented

- Provider-confirmed pullback for reference campaigns and existing generated emails. A revert request is saved before one provider mutation. A lost response becomes read-only reconciliation, never an automatic resend. Editing unlocks only after the same provider campaign reports draft. A sending/sent/foreign campaign never becomes an editable draft by assumption.
- Workspace manual, autopilot and paused modes, revision checked and owner controlled. Enabling autopilot requires a separate explicit UI action. Autopilot queues completed, saved drafts through current brand, approved offer, audience, frequency, overlap, links and remote-edit checks. It does not generate new content, consume AI or bypass the global write lock. Individual pullbacks retain an automation hold; global pause can resume eligible drafts later.
- Durable delivery jobs for generated emails, with immutable source/provider snapshots, leases, persisted mutation intent, current-mode checks immediately before submitting a schedule, and a separate explicit owner reschedule time in the store timezone.
- Pause stops new claims/schedules and queues confirmed schedules for pullback. Interrupted provider calls remain visibly pending until read back; pause is not represented as instant remote cancellation. The existing authorized internal sweep continues persisted work.
- Calendar status prioritizes confirmed sent records, then newer local delivery states, over a stale provider sync. Pullback and uncertain state have specific labels.
- Migrations `20261216093949_campaign_pullback.sql` and `20261216093950_campaign_delivery_control.sql` follow setup migration `20261216093948`; recheck main's migration allocation at merge. Private reads use RLS; browser writes use owner revision-checked commands; privileged claims and progress are service-only.

## Verification

Focused campaign/reference/provider regression: 619 passed, 8 gated skips. Isolated PostgreSQL smoke: 45 assertions, including mode CAS, tenant/role denial, revoke-before-write, paused claims, resume, pullback and cross-source day reservations. A dedicated hosted pgTAP suite additionally checks RLS and command grants. Standalone TypeScript passed after the worker-test type fix. Full suite/build and hosted checks are being collected before release.

The PostgreSQL smoke uses actual prerequisite table DDL in PGlite with a narrow auth fixture; it is not proof of the complete Supabase graph. No migration, live provider mutation, paid AI call or customer message was performed by these tests.

## Remaining

SMS is still planned-only: it needs its own consent, sender, quiet-hour and delivery implementation. Email engagement is never treated as SMS consent. Authenticated full-graph database/browser checks and workspace acceptance precede release. Existing UI/edit/download/results workflows are reused; this does not claim all 24 reference artboards are rebuilt pixel-for-pixel.

## Follow-up verification and contracts

Fresh recipient binding now checks the exact provider campaign/message/audience before a schedule; remote recipient expansion cannot hide behind unchanged subject/HTML fingerprints. Build jobs store their timezone and refuse a changed workspace timezone. Sweeps rotate across workspaces, select eligible builds in SQL and back off failed checks. Selected-campaign controls remount before exposing actions, preventing stale pullback ids or dates.

SMS slots now persist atomically in `campaign_sms_drafts` through migration `20261216093951_campaign_sms_drafts.sql`. Retried submissions cannot create extra slots, and malformed later rows roll the SMS inserts back with the whole batch. `smsDrafts` and `saveSms` setup operations are owner/session bound; copy edits use revisions and remain unscheduled. The calendar uses these canonical stored slots instead of recomputing an existing plan from a future playbook version. Submitted progress can reopen even if brand reads temporarily fail.

The optional SMS readiness check reads the stable 2026-10-15 text messaging API. It verifies active configuration, brand/opt-out fields, active senders and their matching approved carrier registrations with bounded, same-origin pagination. It does not provision numbers or change subscriptions. It is explicitly separate from recipient consent, exclusions and quiet hours. SMS scheduling remains unimplemented while the first-release country scope is pending.

The earlier full local suite passed 7,419 tests with 43 gated skips; isolated PostgreSQL smoke now passes 58 assertions. The earlier lifecycle commit passed the complete hosted migration reset and pgTAP. Final source, migration and authenticated browser checks must be assessed on the latest pushed head. Production build passed before the final SMS preparation changes and is rerunning. The remaining release statements above still apply.

Final scheduling hardening checks the exact recorded variation ids and safe test allocation, not only a deduplicated subject fingerprint. All stored design/subject variants pass current content rules. Both reference and generated-email scheduling refuse remote changes before a provider mutation.

`/api/internal/campaign-delivery` is a separate provider-only lane in the existing scheduled workflow. It runs bounded automation and persisted generated-email delivery independently of AI generation. The workflow retains its existing enablement switch, credentials, cadence and retry count; its timeout increases to 35 minutes to accommodate the added bounded lane. The existing reference worker retains its own endpoint, with pullback/schedule jobs selected first. No live scheduler setting was activated.

A bounded post-response runner accelerates an explicit generated-email intent while preserving the database lease/checkpoint as its source of truth. Polling may resume only an already queued owned delivery. Unknown/blocked results stop without repeating mutations. The UI can close without discarding the accepted job.

Latest broad local run: 7,424 passed, 43 gated skips. Full hosted database reset/pgTAP passed on SMS preparation commit `38e9180e65e3472f0bb7538303cd300bf53bba92`; the latest guard/runner changes still require checks on their final head. Production build, TypeScript and 58 isolated PostgreSQL assertions passed before those last guards. One test mock chain needed a second Prettier pass; no formatting gate or test was disabled. SMS delivery remains gated on the country decision and its own eligibility/quiet-hour implementation.

## Klaviyo SMS handoff

The owner confirmed that each brand uses the countries available in its own Klaviyo account and sends through Klaviyo. GROS uses current sender configuration and the countries returned by active, approved senders. There is no GROS country allowlist.

The owner saves copy and a Klaviyo segment, then creates an unscheduled native SMS campaign. The provider segment must be active, fully processed, and have an AND group requiring subscribed SMS marketing consent. An OR group that can match on email engagement alone is insufficient. Klaviyo applies its consent, suppression, regional sender and quiet-hour rules at delivery. Inline SMS creation includes the selected segment, smart sending, brand identification and opt-out language.

A service-only database command claims the draft's exact revision before the provider request. GROS records the returned campaign ID and links to its Klaviyo review. If the create response is uncertain, the status action looks up the exact campaign marker. An uncertain call never causes another create. Draft edits are locked after export so the two copies cannot silently diverge.

Klaviyo's Campaign API revision 2026-10-15 does not expose the quiet-hour delay or skip decision documented in its campaign review. The owner makes that choice when scheduling in Klaviyo. GROS calls only campaign creation and read endpoints for SMS. The existing provider write lock still governs draft creation. SMS scheduling, delivery, and receipt counts belong to Klaviyo. Live acceptance needs a designated test account and its actual sender configuration.

The PR also incorporates main's Figma changes. Saved campaign products, offer, brief, and the workspace-local send instant feed the native reference design. The design planner receives only the selected product assets while the full brand archive remains available to the native workspace. Provider scheduling and pullback use the existing delivery branches.

D24 release order follows the already-applied Figma agent intake migration `20261216093947`. The release matches that migration’s file to its recorded production version, with identical SQL. The Campaigns migrations follow as `20261216093948` through `20261216093952`. Recheck the migration order before merge.
