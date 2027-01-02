# SEG-PROPOSE-001 — Campaign audience proposals stay in GROS

Status: implementation complete; locally verified; ready for review.

Owner request: campaign discussion and preview must search existing audience conditions and reuse them, with campaign exclusions when supported. Unmatched conditions remain internal until authorized campaign preparation; ten abandoned email conversations must create zero unnecessary provider segments.

Owned paths: features/segments/, campaign setup/chat contracts and preparation, affected provider/build audience contracts and tests, GROS prompt and library guide, this handoff.

Authorization boundary: read-only audience proposal during conversation, save, letter and preview; only an owner-confirmed build prepares the selected audience in Klaviyo. Existing manual/Autopilot scheduling permission and delivery checks remain required. No live provider writes are used for verification.

Contracts: proposed audience rules are saved in the existing setup JSON, never in the global Klaviyo audience picker. Server-side materialization revalidates rules and performs a complete bounded search before creating anything. Missing/incomplete searches fail closed at materialization.

Migrations: none; setup JSON already supports additive data within its size bound.

Verification: pending.

Implementation: proposals are carried in `SendAnswers` and `SetupInput.audienceProposal`, and rendered as local choices only. Chat and campaign setup description controls call the read-only `propose` operation. Existing explicit standalone segment creation remains intentional; it cannot return a broader base audience while silently dropping campaign exclusions.

Reuse: all bounded segment-definition pages must be complete before creation; matching ignores names, condition order and equivalent count/date spellings. Existing base plus exclusion segments become campaign-local exclusions. The current plan, built-email, draft-push and reference-design contracts preserve those IDs, and delivery refuses a missing exclusion. No existing segment is edited.

Count evidence: a raw base count cannot prove the filtered campaign size. GROS shows an estimate only for a fresh, processed response with the same full eligibility and audience conditions. Otherwise it leaves the estimate unavailable.

Prompt integration: updated `gros-assistant` to `2027-01-02.3`; its existing catalog registration imports the runtime definition, and the execution guide explains proposal/reuse/authorization. The segment-rule translator's existing registered prompt is reused without a new AI template.

Verification:

- Integrated acceptance: start and abandon ten different Send an email conversations, using the real audience service and a recording fake provider. Ten `propose` requests, zero provider segment creates, zero internal segment-save writes, and no proposal added to shared audience choices.
- Five authorized ideas with identical conditions and different names prepare one provider segment. Reusing a base plus recent-order exclusion makes no additional segment.
- 417 targeted tests passed across audience rules/services, chat, setup, preview, preparation, build, provider push, delivery and the prompt inventory.
- The final boundary and Figma worker rerun passed 208 tests in 21 files after installing the worker's already-locked dependencies with the same command as CI (`npm ci --prefix workers/figma-proof --ignore-scripts`). No lockfile or dependency declarations changed.
- Production build, final TypeScript check, changed-file ESLint, Prettier and `git diff --check` passed.
- Repository-wide run: 12,273 passed, 43 skipped, two failed tests and four dependency import failures in the initial run. The delivery test's expected argument list was updated for exclusions; its rerun passed. The prompt-inventory scan exceeded the initial 5-second budget while the build was running; its 15-second-budget rerun passed. All four missing-worker-dependency suites passed in the worker rerun. These reruns cover every reported failure; no production check was disabled.
- Browser journey helpers were updated for the proposed-audience dialog. The full Playwright/database journey was not run in this workspace; the ten-conversation acceptance above runs the interactive React conversation through the actual server service with fake AI/provider dependencies.

No live Klaviyo writes, sends, production deployment or database migration. Segment creation is deferred to explicit owner-confirmed draft preparation. Actual sending continues through the existing Manual/Autopilot authorization and fresh delivery checks.
