# Grey Retention repository instructions

This repository is a clean-room implementation derived from observed product behavior. Do not copy proprietary source, private prompt text, credentials, customer content, or secrets into code, fixtures, documentation, commits, or tool output.

Before changing code, read completely:

1. `docs/BUILD_BRIEF.md` (start here: what we build now, which document wins, owner decisions, lanes)
2. `docs/VISION.md` (the owner's v2 product brief: the source of truth for product rules, steps and gates)
3. `docs/ARCHITECTURE_BLUEPRINT.md` and `docs/SYSTEM_ARCHITECTURE.md` (code structure)
4. `docs/BUILD_LEDGER.md` (history) and the files in `docs/handoffs/` for the area you change

For screens, read `docs/DESIGN_RULES.md` and `docs/DESIGN_RESET.md` first. The hard anti-decoration and minimal-motion rules apply to every design/prototype/UI change; current design scope is desktop/laptop first. The old-app 1:1 rebuild and current visual direction are superseded. Use `docs/UI_REBUILD_SPEC.md`, `docs/DESIGN.md` and `docs/OWNER_JOURNEYS.md` only as historical/functional references, never replacement layout requirements. Capture explicit owner to-dos in `docs/PROJECT_TODOS.md` after each discussion; distinguish proposals, approved decisions and verified implementation. Use `GREY_RETENTION_DISCOVERY.md` for behavioral reference only. Old plans live in `docs/archive/`; don't follow them. The architecture blueprint wins when the original product exhibits a defect or contradiction.

## Working rules

- Work only on the assigned task ID and owned paths unless integration requires a narrowly justified change.
- Inspect the current worktree and ledger before starting; preserve unrelated work.
- Claim the task by creating `docs/handoffs/<TASK-ID>.md` with its status, task name and owned paths.
- Do not silently change shared contracts. Record any necessary change in the task's handoff file.
- Respect the migration-number allocation in the ledger. Never renumber a shared migration.
- Keep route components thin; business logic belongs in `features/` or `lib/`.
- Validate all server inputs, authorize on the server, and keep RLS enabled.
- Never expose Supabase service role, provider keys, integration credentials, encryption keys, or cron secrets to the browser.
- External systems must be accessed through typed adapters with fake/fixture implementations.
- Long-running or retryable work must use the job/queue abstraction and be idempotent.
- Do not add a dependency or rewrite shared configuration merely for convenience. If required, explain it in the handoff file.
- **One notes file per task (CI-007).** Write your status, owned paths, migrations, contract changes and handoff in `docs/handoffs/<TASK-ID>.md`, never in `docs/BUILD_LEDGER.md`: when every task edited that one file, every merge put the other pull requests in conflict. The ledger stays as history to read. This wins over any older instruction to add a ledger row or entry.
- **Merge one at a time (CI-007).** When your checks are green, merge your own PR, then the next one goes. Do not merge `main` into a waiting PR just because `main` moved: every update restarts all its checks. Update it only when GitHub shows a conflict, or when your migration number no longer sorts after the newest on `main`. Never merge on a red or running check, and look at the CI run on `main` after merging: if it is red, fix that before anything else is merged.
- Do not use hardcoded tenant/user IDs outside deterministic seed fixtures.
- Add tests for behavior, authorization boundaries, state transitions, and failure paths introduced by the task.
- Run the relevant checks plus typecheck before handoff. Run the full suite when touching shared contracts.
- Finish the task's handoff file before declaring completion.
- Do not deploy, connect live providers, send email, consume paid AI, or mutate external accounts unless the user explicitly authorizes that step.

## Every AI feature includes its prompt library entry

Owner requirement, 9 December 2026: the owner must never add new feature prompts to the admin library manually. Updating the library is part of implementing and shipping every AI feature.

- Before calling an AI feature complete, include each writing, planning, analysis, repair and critique template in `features/admin-console/agents.ts`, with its execution guide in `prompt-guides.ts`. This is the implementation agent's work, not an admin setup task for the owner.
- Wire the entry to the actual model call through `runAgent` or the versioned prompt resolver. A catalog-only description that cannot affect execution is incomplete.
- Give each template a stable key, compatible code version, editable base, workflow, real source locations, trigger, inputs, output and an explanation of generated context. Keep private brand/user inputs out of the stored base; add them per run.
- Reuse prompt history, rollback, authorization, model constraints and output validation. Distinct repair/critique variants need their own entry when their base instructions differ.
- Run `features/admin-console/prompt-inventory.test.ts` and the affected runtime tests. The build's test checks discover source prompts and reject missing/unknown entries. Do not disable those checks, pin the catalog to a fixed count, or leave registration as an owner follow-up.

## Shared code ownership

- Foundation/integration owner: root configs, lockfile, dependency changes, shared result/error/env/logging contracts, generated database types, CI.
- IAM: auth, tenancy, request context, membership/invite policies, `2026091401xxxx` migrations.
- UI: project-owned UI primitives, role shells, navigation, shared loading/empty/error states.
- AI/Brand: brand context, prompts, knowledge injection, provider-neutral AI execution, `2026091402xxxx` migrations.
- Integrations: jobs/queues, provider adapters, Klaviyo/Shopify, dashboard sync, `2026091403xxxx` migrations.
- Campaigns: campaign/calendar/audience/content state, `2026091404xxxx` migrations.
- References: template/reference/competitor domains, `2026091405xxxx` migrations.
- Designers: assignment/submission/review workflow, `2026091406xxxx` migrations.
- Support: team/settings/holidays/support/feedback/notifications, `2026091407xxxx` migrations.
- Operations: packages, reports, admin operations and provider status, `2026091408xxxx` migrations.
- Final integration: cross-domain fixes and `2026091409xxxx` migrations.

When path ownership overlaps, coordinate through a typed interface or leave an integration note instead of editing another workstream's implementation blindly.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
