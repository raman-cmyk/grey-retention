# CAMP-SESSION-001 — Continuous email creation

Status: implementation complete; final validation in progress. PR: https://github.com/raman-cmyk/grey-retention/pull/1248.

## Owner request

Keep Campaigns → New → Send an email continuous from Describe through choosing a design, generation and the completed email. Autosave the campaign's brief, product, explicit no-offer choice, audience and exclusions, date, timezone and selected reference. Closing the browser during generation must resume the same email without collecting those facts again. A failed step needs a retry on the saved job.

This supersedes GROS-ASK-006's disposal of closed conversation progress. Closing hides the session; Resume email and the calendar reopen it. Explicit New and Start over create a separate session, with late callbacks isolated from it.

## Implementation

- One request UUID from the first conversation change; a validated, bounded `conversation` checkpoint on the existing `campaign_setups.input`. The existing owner authorization, RLS, optimistic revision and request-key uniqueness remain in charge. No additional campaign/session table.
- A workspace-and-user-scoped browser checkpoint covers closing before a save response. Server saves are serialized. Recovery finds the owner's original request after a lost response and refuses to overwrite a conflicting newer revision. Long histories trim only older transcript lines; confirmed answers and the complete campaign brief remain. Typed conversation history also lives in the existing GROS chat.
- Selecting a design saves and submits immediately, without a dashboard redirect, additional questions or an external-tab handoff. The setup and its atomic submission retain the same generated job. A lost submission response is read back before any new save or build.
- Unfinished emails appear on their chosen date in Campaigns. Submitted jobs point back to their saved creation setup. Browser recovery also offers Resume email above the calendar.
- The existing reference-campaign reader, polling, editable preview, draft saving and explicit scheduling checks render inside the creation panel. The conversation stays mounted beside it. The latest CHAT-ROOM-001 layout was integrated; the independent design window keeps its current layout. Confirmed segment rules are retained and shown, including exclusions. The send timezone is visible. Ready updates the workflow's Approve step.
- Progress is read from the existing job, without simulated percentages or completion timers. Failed generations, including held drafts, offer Retry generation. Delivery and unknown provider outcomes retain their existing reconciliation guards.

## Owned paths and contracts

Campaign-workspace session/progress, setup orchestration, read model and tests; the reference preview's embedded presentation and its existing retry action/eligibility/store; the campaign setup API's owner-scoped `recover` operation; corresponding browser fixtures.

The optional conversation checkpoint is UI data, not an executable build plan. Current products, eligible audience, offer rules, reference authorization and send time are still validated by the server before submission. Confirmed audience-rule text describes the segment actually created; the stored segment ID remains the delivery audience.

Migration: `20270102000300_campaign_creation_resume.sql`. Guided design selection makes an existing queued client design job available now, independently of its later send date. The owner-only retry RPC reoffers the same failed client job, preserves its draft, assets and setup, checks the current revision, refuses active worker leases and excludes accepted or delivery/scheduling/pullback work. Existing submission privileges are retained. Apply and verify this migration before release.

No prompt base, model, provider or dependency changed. This uses the existing connected Claude design queue; that consumer must be running to fulfil queued generation. It does not provision a new autonomous designer or bypass account setup, QA, credits or the Klaviyo write lock.

## Verification

- Integrated campaign/reference/API regression run: 63 files, 660 tests passed after merging current main. Additional focused coverage includes serialized autosaves, lost create/build responses, submitted-job recovery, cross-owner cache isolation, retained no-offer/audience/exclusions/timezone, inline preview and held-draft retries.
- Isolated PostgreSQL smoke check using the actual new migration and prerequisite commands passed: immediate queue, New York send instant, idempotent submission, retained draft/brief, owner/foreign/staff boundaries, stale revisions, active leases and delivery guards. Command: `PGLITE_MODULE=/path/to/pglite/dist/index.js node scripts/test-campaign-session.mjs`. This is not the complete Supabase migration graph or hosted pgTAP.
- Synthetic Chromium journey passed against the integrated UI: closed the browser during an accepted generation, reopened the same profile, resumed the original job, then displayed its completed preview with subject, preview text, audience, timezone and actions inside one dialog. Exactly one build request; no browser errors. Checked 1470×775 and 1280×620. Saved fixture screenshots are in the task workspace, not customer captures.
- Formatting and touched-file zero-warning lint passed. Final standalone typecheck, production build and focused reruns: pending final record.
- The initial repository-wide test attempt did not complete before integration of updated main. Under concurrent build/browser load, existing timing tests in `angles/email-reader`, `onboarding/site/fonts`, `strategy/screen`, `copy-qa/never-words` and `email-generation/html` exceeded their time bounds. No thresholds or unrelated tests were changed. Isolated reruns and final CI status: pending.

No production migration, deployment, live model generation, provider connection, email send or schedule was performed. Full authenticated Supabase/browser release checks and real connected-designer acceptance remain separate from the fixture proof.
