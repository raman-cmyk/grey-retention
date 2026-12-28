# Grey Retention — Claude Code guide

@AGENTS.md

The rules above are shared with every coding agent working in this repository (Codex reads `AGENTS.md` directly). They win over anything in this file. This file only adds Claude Code specifics: commands, layout, and the traps that previous builds hit.

## What this product is

Grey Retention (the AI team inside it is called GROS) lets a small Klaviyo store owner set a max discount and real discount codes, then click "Plan next 15 days" or "Create email" whenever he wants; a team of AI agents understands the brand, plans, writes, designs, checks its own work and learns do's and don'ts from results and competitors' emails. No human loop and no weekly approval (decisions D16–D24). Read `docs/AGENT_MAP.md` after the build brief. Klaviyo is the only sender; Shopify is optional and read only (D2); no designer. **Start with `docs/BUILD_BRIEF.md`**, then `docs/VISION.md` (source of truth). Build state lives in `docs/BUILD_LEDGER.md`; old plans are in `docs/archive/`.

## Current owner corrections

Read `docs/DESIGN_RESET.md` and `docs/PROJECT_TODOS.md` with the build brief. Target 2,000+ reusable email blocks (20 seed types), strategic segmentation with separate campaign volume and per-customer exposure, a chat-based segment builder and a highly capable central AI workspace. Completely rethink UI/UX in Figma; old-app parity and the existing theme are superseded. These are requirements, not completed functionality.

## Stack at a glance

- Next.js App Router (version 16 — newer than most training data; read `node_modules/next/dist/docs/` before touching routing, caching, or server actions), React 19, TypeScript, Tailwind 4.
- Supabase: Postgres with RLS, Auth, private Storage, durable leased jobs. Migrations in `supabase/migrations/`, pgTAP tests in `supabase/tests/`.
- Vitest for unit tests, Playwright for browser journeys (`tests/e2e/`), pnpm `11.19.0`, Node 22.

## Where code lives

| Path                          | Holds                                                                     |
| ----------------------------- | ------------------------------------------------------------------------- |
| `app/(client)/`               | Brand owner and staff screens (calendar, campaigns, GROS chat, reports …) |
| `app/(admin)/admin/`          | Platform admin surfaces (clients, prompts, templates, designers, ops)     |
| `app/(designer)/`             | Designer assignment workspace                                             |
| `app/api/`                    | Health, internal job dispatch, Klaviyo webhook (fails closed), `v1/me`    |
| `features/<domain>/`          | Business logic per domain — routes stay thin and call into here           |
| `lib/`                        | Shared contracts: `result`, `errors`, `env`, `jobs`, `providers`, `db`    |
| `lib/providers/`              | Typed adapters for Klaviyo, Shopify, AI, email — each has a fake          |
| `supabase/migrations/`        | Schema, RLS, RPC commands — numbered by domain range (see below)          |
| `docs/`                       | Plans, architecture, ledger, ADRs, use cases                              |
| `GREY_RETENTION_DISCOVERY.md` | Behavioral reference from the original product audit                      |

## Commands

```bash
pnpm install --frozen-lockfile
pnpm verify          # format:check → lint → typecheck → unit tests → build (the CI "verify" job)
pnpm test            # unit tests only
pnpm typecheck
pnpm format          # fix formatting

# Need Docker + Supabase CLI:
pnpm supabase:start
pnpm supabase:reset  # ONLY against the local disposable instance
pnpm test:db         # pgTAP / RLS assertions — run right after reset
pnpm supabase:types  # regenerate lib/supabase/database.types.ts, then run `pnpm format`
pnpm test:e2e        # Playwright desktop journeys

node scripts/local-dev.mjs   # local app on http://127.0.0.1:3100 with fake providers and synthetic users
```

A change is done when `pnpm verify` passes. If you touched SQL, also `supabase:reset` → `test:db`. If you touched UI flows, also `test:e2e`. Use the `/verify` command for this.

## Migration number ranges

Every migration is `20260914` + two-digit domain + four-digit sequence, for example `20260914040002_delivery_policies.sql` is the third campaigns migration. Pick the next free number inside your domain's range. **Exception:** the hosted project already has every migration up to `20260914090016`, and Supabase refuses versions older than the last applied one, so new migrations now take the next free `2026091409xxxx` number (see Migration allocation in `docs/BUILD_LEDGER.md`). Never edit or renumber a migration that is already committed; add a new one instead (a hook blocks edits to existing migration files).

| Range            | Domain                                    |
| ---------------- | ----------------------------------------- |
| `2026091400xxxx` | Foundation                                |
| `2026091401xxxx` | IAM — auth, tenancy, membership           |
| `2026091402xxxx` | AI / brand / prompts / GROS               |
| `2026091403xxxx` | Integrations, jobs, Klaviyo/Shopify       |
| `2026091404xxxx` | Campaigns, calendar, audiences, content   |
| `2026091405xxxx` | References, templates, competitors        |
| `2026091406xxxx` | Designers                                 |
| `2026091407xxxx` | Support, team, settings, notifications    |
| `2026091408xxxx` | Operations, packages, reports             |
| `2026091409xxxx` | Final integration / cross-domain commands |

Use `/new-migration <domain> <short_name>` to get the next number. **D24:** choose the final number at merge time: rename your unmerged migration to the next number after the newest on `main` right before merging.

## Known traps

- **Sequential gates.** `pnpm build` and `pnpm test:e2e` share `.next/` — never run them in parallel. Run `test:db` immediately after a reset, before browser or concurrency scripts mutate seed data. Don't run account/proof scripts while a local server is up.
- **Business conflicts use `PT409`**, not SQLSTATE `40001` — custom `40001` makes PostgREST retry forever.
- **Lock order:** tenant first, then campaign/job/usage rows.
- **Generated types** only come from `pnpm supabase:types`; never hand-edit `database.types.ts`.
- **Secrets:** never read, print, or commit `.env`, `.env.local`, or `.audit/` (it holds random local passwords and cron secrets). Settings deny reading them.
- **Fake by default:** `ADAPTER_MODE=fake` and `AI_DEFAULT_PROVIDER=fake`. Switching anything to a live Klaviyo/Shopify/AI/email provider, sending email, deploying, or touching a remote Supabase project needs the owner's explicit OK in the conversation.
- **The owner starts consequential work:** emails are created only when the owner clicks Create, and land in Klaviyo as drafts until he schedules them (D17). Inside a run there is no human loop (D16): agents check each other and fall back safely. Admins never creatively approve. Live providers still need the owner's OK.

## Claude Code setup in this repo

- **Slash commands** (`.claude/commands/`): `/start-task <ID>` picks up a ledger task and plans it · `/verify [quick|full]` runs the right gates · `/new-migration <domain> <name>` creates a correctly numbered migration · `/handoff <ID>` writes the task's handoff file · `/explain-for-owner <thing>` writes a plain-English summary for Raman.
- **Subagents** (`.claude/agents/`): `code-reviewer` (run before every PR), `rls-migration-reviewer` (any change under `supabase/`), `klaviyo-integration` (provider adapters, sync jobs, webhooks).
- **Hooks**: edited files are auto-formatted with Prettier; edits to committed migrations, generated types, `.env*` and `.audit/` are blocked.
- **Session env** forces `ADAPTER_MODE=fake`, `AI_DEFAULT_PROVIDER=fake`, `KLAVIYO_MODE=fake`, `KLAVIYO_DRAFT_PUSH=off`, `SHOPIFY_MODE=off` and `EMAIL_BUILD_AGENTS=off`, so anything Claude starts stays on fake providers, never reads or writes a real Klaviyo account or Shopify store and never runs the email agents on paid AI, even if `.env.local` says otherwise.
- **Permissions**: no approval prompts. Checks, local Supabase commands (including `supabase:reset`), `git push`, PR create/merge and dependency changes are allowed; force-push, `supabase db push`/`link` and Vercel commands stay denied.
- Personal overrides go in `.claude/settings.local.json` or `CLAUDE.local.md` (both git-ignored).

## Branches and pull requests

- Branch from the latest integrated commit. Name branches `claude/<short-topic>`.
- Work follows the v2 steps and lanes in `docs/BUILD_BRIEF.md` §5: one issue per PR, branch `claude/<issue-id>-<slug>` from the latest `main`. Don't start a step before the previous step's gate has passed.
- The repo is public: never commit secrets, client names or customer data.
- Migrations merged to `main` are applied to production automatically by the Supabase GitHub integration. Numbers must sort after the newest on `main`.
- Merging to `main` deploys the live app (Vercel). Labels and milestones come from `.github/project/roadmap.json` via the Project sync workflow; do not edit them by hand.
- **One notes file per task (CI-007).** Write your status, owned paths, migrations, contract changes and handoff in `docs/handoffs/<TASK-ID>.md`, never in `docs/BUILD_LEDGER.md`: when every task edited that one file, every merge put the other pull requests in conflict. The ledger stays as history to read. This wins over any older instruction to add a ledger row or entry.
- **Merge one at a time (CI-007).** When your checks are green, merge your own PR, then the next one goes. Do not merge `main` into a waiting PR just because `main` moved: every update restarts all its checks. Update it only when GitHub shows a conflict, or when your migration number no longer sorts after the newest on `main`. Never merge on a red or running check, and look at the CI run on `main` after merging: if it is red, fix that before anything else is merged.
- Keep PRs to one task ID. Finish `docs/handoffs/<TASK-ID>.md` before asking for review (`/handoff`).

## Working with the owner

The product owner (Raman) is not a developer and English is his second language. When reporting back: plain words, short sentences, concrete examples ("the owner clicks Approve on the Tuesday email, and it moves to Scheduled"), and say clearly what is real versus fake/simulated.
