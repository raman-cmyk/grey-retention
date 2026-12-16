# CAMP-SETUP-001 — Campaign setup backend

Owner request, 15 December 2026: implement the attached Campaigns workflows with a quality backend. Baseline: `1bc1e303` on `raman-cmyk/grey-retention`. Work is isolated on `codex/campaigns-complete-backend`; unrelated popup work in another checkout is preserved.

## Implemented

- The Campaigns page has a direct setup path for a single message, any of the 34 sequence playbooks at three intensities, or adapting a selected reference. Existing GROS conversations remain available. Product, audience, approved code, dates and individual design choices are explicit controls. Draft settings autosave after a pause, can be saved explicitly, and can be resumed from Your setups. Preview precedes the separate Create drafts action.
- `/api/v1/campaign-setups` provides options, private listing/read, revision-checked save/archive, server preview and confirmed submission. Inputs are strict, bodies are bounded, origins and owner permissions are checked, and all tenant/actor identities come from the session. Read replies are uncached; read operations do not invalidate the calendar.
- `campaign_setups` persists configuration, request identity, revision, timezone and accepted job mappings. RLS and command-only writes protect records. Same-request retries return the saved setup; conflicting reuse is refused. Stale revisions cannot overwrite or submit a newer configuration. Submission is one database transaction: either every selected existing build job and its mapping is saved, or none is.
- Preparation re-reads the real catalog, approved discount limits/codes, engaged audience and authorized original references. No fallback to another product, audience, code or a sample store. Expiry is checked against every selected send. Past messages require explicit skips. UTC instants use the workspace timezone and DST rules. Generic-builder ambiguous clock hours are refused; reference jobs retain a chosen occurrence.
- Code rebuilds touchpoints from the library rather than executing client-supplied rows. Longer sequences split into existing 15-day, 10-email build batches. These plans explicitly carry `own: true` and `sample: false`, so the existing worker reads the real store. Reference-based designed messages use existing `reference_campaigns`; other email messages use existing `strategy_runs` and `email_builds`. Current workers, leases, checkpoints, spend accounting, registered prompts, content QA, write locks and provider idempotency are retained.
- Reference requests mechanically restrict their product and offer inputs to the saved selection, rather than relying on the model to honor prose. Missing selected products/codes stop generation before spending. Generation retries retain setup identity and send choices. Generated subject, preview and links remain authoritative; choosing a date does not overwrite generated content or claim a schedule.
- Planned SMS messages remain visible on the calendar and in the saved setup with their limitation. They are never converted to email or marked scheduled/sent.
- `/api/v1/campaign-opportunities` reads current stored customer findings and can request the existing leased Klaviyo insights refresh. Sample/disconnected data cannot become live findings. Stale/incomplete reads need refresh before the Build this link is enabled. Historical spending is not summed across overlapping groups or described as forecast revenue. Links preserve the exact audience idea and its existing eligibility review.

## Shared contracts and migration

`replicaRequestSchema.selection` is optional for backwards compatibility and carries selected product ids and an approved code or null. Existing requests retain their original behavior. Dynamic setup context feeds the existing registered reference agents; there is no new prompt base, model, runtime dependency, allowance or provider setting. `CampaignCard.setupId` optionally links planned SMS rows to their saved setup.

Migration: `20261216093948_campaign_setups.sql`. Recheck current main and choose the next migration number at merge under D24. It also replaces the existing retry command with the same guards and adds preservation of the `setup` checkpoint key. The migration must precede application activation. Do not deploy the application without applying and verifying it.

An optional `scripts/test-campaign-setups.mjs` runs the actual migration and prerequisite table DDL in a separately installed PGlite, selected through `PGLITE_MODULE`. It adds no application/package/lockfile dependency. This is an isolated PostgreSQL smoke check, not a substitute for the complete Supabase migration graph, auth integration or pgTAP. Hosted pgTAP assertions are in `supabase/tests/campaign_setups.test.sql`.

## Verification

- Focused campaign/reference/API regression run: 456 passed, 8 gated checks skipped. Subsequent form, route and runtime checks also passed after the final fixes. Every library playbook is checked across its intensities and compatible batch windows.
- Isolated PostgreSQL smoke test: 26 assertions passed, including ownership/RLS, stale revisions, idempotent batches, transaction rollback, reference/SMS separation, retry preservation, changed timezone and revoked owner membership. The hosted pgTAP suite is authored but not run here.
- Full unit-suite attempt: 7,350 passed, 43 gated checks skipped, one existing photo HTTPS test timed out. Its intended connection is loopback through a custom DNS lookup; the host's automatic HTTP proxy intercepted it. Running the unchanged photo suite with `NODE_USE_ENV_PROXY=0` passed all seven tests. No test, assertion or timeout was disabled or increased.
- Repository-wide ESLint, standalone TypeScript with a 4 GB heap, formatting and whitespace checks passed. The default build compiled, then its type-check child reached its 2 GB heap limit. `NODE_OPTIONS=--max-old-space-size=4096 next build` subsequently passed compilation, TypeScript, page generation and route finalization.
- The first full-suite attempt was discarded after the dependency root was changed while it was running; the counts above come from the subsequent stable-root run. The existing dependencies were copied locally to satisfy Turbopack's filesystem-root rule; package and lockfiles were unchanged.

No production migration, deployment, paid generation, customer message, or Klaviyo mutation was performed during implementation.

## Remaining release and product work

- Apply the full migration graph and run Supabase pgTAP and authenticated browser end-to-end tests in an environment with Supabase/Docker. This environment has neither the local database service nor configured test accounts. Do not infer those checks from PGlite or component mocks.
- Release only after hosted checks and real workspace acceptance. The repository requires explicit authorization for deployment/provider activation; this task has not changed live settings.
- SMS stays planning-only until a typed provider implementation verifies current SMS consent, exclusions, quiet hours and delivery/reconciliation. Selecting email-engaged recipients is not SMS consent.
- Autopilot scheduling, provider-confirmed pause/cancel and pull-back-to-draft remain outside this implemented setup path. It deliberately creates drafts and retains the existing explicit scheduling checks. The attachment's automatic-send completion wording is not shown for this operation.
- The existing independent email editor, generation progress, HTML download and results workflows are reused. This change does not claim a pixel-for-pixel implementation of all 24 reference artboards or invent competitor click/revenue metrics.
- The existing scheduled sweep must run reliably to continue a batch after the response budget; this change does not provision a new external scheduler. Background dispatch is accelerated after submission, and persisted existing queues retain everything not reached in that budget.
