# Grey Retention

White-label retention campaign operating system. Clean-room MVP built from documented product behavior.

**Start here:** [`docs/BUILD_BRIEF.md`](docs/BUILD_BRIEF.md).

## Start

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

Default `ADAPTER_MODE=fake` keeps local development independent from Supabase, Klaviyo, Shopify, email, and paid AI providers while foundation work proceeds.

## Verification

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
```

Database commands require Docker and Supabase CLI:

```bash
pnpm supabase:start
pnpm supabase:reset
pnpm test:db
pnpm supabase:types
```

## Project contracts

Read in this order:

1. `docs/BUILD_BRIEF.md` — start here: what we build now, which document wins, owner decisions
2. `docs/AGENT_MAP.md` — the AI agents and how an email is built
3. `docs/PROJECT_TODOS.md` — the owner's open to-dos
4. `docs/ARCHITECTURE_BLUEPRINT.md` and `docs/SYSTEM_ARCHITECTURE.md` — how the code is structured
5. `docs/BUILD_LEDGER.md` — current tasks, blockers and decisions in force

Also: `docs/VISION.md` (the owner's original v2 brief), `docs/DESIGN_RULES.md` and `docs/DESIGN_RESET.md` (for screens), `docs/adr/` (architecture decisions) and `docs/archive/` (history only, don't follow).
