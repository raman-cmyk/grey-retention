# Cleanup plan: what to delete, what to merge

Written 4 December 2026 at the owner's request ("the code base has become too complicated and heavy"). The owner then asked to "clean the whole app up", so the plan below was carried out on branch `claude/amazing-keller-r297yu`, including the recommendation in Part C (retire the design studio).

## Status

| Part | State                                                                                                                                                                                         |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A    | Done: designer workspace, weekly approval and the old sidebar deleted (the two empty admin pages were built instead, see A3).                                                                 |
| B    | Done: the sample-data pipeline no longer runs every minute; its code, the old draft page and the sample tools on Brand assets are deleted. Old addresses redirect to Inspiration or the Plan. |
| C    | Done (option 1): the design studio is deleted (decision D28). The design engine, coded blocks and the letter stay.                                                                            |
| D    | Done: 11 old documents moved to `docs/archive/`, one reading order, the ledger cut from 5,157 to about 370 lines (the full one is archived).                                                  |
| E    | Done: `features/` went from 58 to 26 folders. Each group moved under one parent (`email/`, `competitors/`, `brand/`, `plan/`, `klaviyo/`, `learning/`); only paths changed.                   |
| F    | Done: migration `20260914090145_drop_retired_functions.sql` drops 35 database functions only the deleted code used. Tables stay (D3). See the end of this file.                               |

## The short version

The app has about 365,000 lines in 1,687 files. A lot of that is real work: keeping each store's data private, safe retries, and tests. But it also carries three older versions of the product that were never removed:

1. **The first version (sample-data pipeline):** fake copy, fake SVG pictures and a fake calendar. It still runs every minute in the live app through the scheduled job.
2. **The designer and weekly-approval version:** retired by decisions D3 and D17. The pages still exist; a rule just answers them with "Not found".
3. **Several ways to draw an email:** coded blocks, the design studio (AI-designed sections turned into pictures) and the design engine (copy a layout 1:1). All three are kept, but two are switched off.

| Part | What                                         | Size (about)                      | Risk               | Needs from you       |
| ---- | -------------------------------------------- | --------------------------------- | ------------------ | -------------------- |
| A    | Delete code nobody can reach                 | 5,200 lines                       | Very low           | A yes                |
| B    | Delete the old sample-data pipeline          | 2,300 lines + 21 database tests   | Low, one check     | A yes                |
| C    | Pick one way to design emails                | up to 17,000 lines                | Medium             | **A product choice** |
| D    | Cut the documents down                       | 4,000 lines moved, ledger trimmed | None for the app   | A yes                |
| E    | Merge overlapping folders (no new behaviour) | moves, not deletes                | Medium (big diffs) | A yes, later         |
| F    | Database clean-up                            | one new migration                 | Medium             | A yes, after A and B |

---

## Part A. Delete code nobody can reach (safe)

Each item below is dead today: no menu, link or job leads to it, or a rule already answers it with "Not found".

| #   | What                             | Where                                                                                                                                                                        | Lines  | Why it is dead                                                                                          |
| --- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------- |
| A1  | The designer workspace           | `features/designers/`, `app/(designer)/`, `app/(gros-auth)/designer/login`, `app/(admin)/admin/designers/`, `components/shell/` (the old sidebar, only the designer uses it) | ~3,900 | D3: no designer. `proxy.ts` already sends every `/designer` and `/admin/designers` page to "Not found". |
| A2  | Weekly approval                  | `features/approval/`                                                                                                                                                         | ~1,260 | D17: no weekly approval. No other code imports it. `proxy.ts` answers `/copy-review` with "Not found".  |
| A3  | Empty admin pages (dropped)      | `app/(admin)/admin/prompts/`, `app/(admin)/admin/templates/`                                                                                                                 | 0      | Not removed after all: ADM-PROMPTS (#730) and ADM-TEMPLATES (#732) built both pages.                    |
| A4  | The "retired route" rules        | the designer and approval checks in `proxy.ts`, `features/designers/retired-paths.ts`, `features/approval/retired-paths.ts`                                                  | small  | Once the pages are gone, those addresses give "Not found" by themselves.                                |
| A5  | Small pieces only the above used | e.g. `escape` in `features/rendering/renderer.ts` used by approval, designer parts of `features/brand/assets/`, designer test accounts in `tests/e2e/accounts.ts`            | small  | Removed together with A1 and A2.                                                                        |

**What you will see afterwards:** nothing changes on any screen you use. The old designer and approval addresses still show "Not found".

**Not deleted in Part A:** `features/segments/rules.ts` is also unused today, but it is the start of strategic segmentation (SEG-STRATEGY-001), which you asked for. It stays.

---

## Part B. Delete the old sample-data pipeline (one check first)

This is the first version of the product. It makes fake copy, fake SVG pictures and a fake calendar with sample providers only. The scheduled job (`app/api/internal/jobs/route.ts` → `features/cron/scheduler.ts` → `runFixtureJobs`) still runs it **every minute in the live app**, for every workspace. The real work (Plan next 15 days, Create email, inbox reading, Klaviyo push) runs on its own paths and does not need it.

| #   | What                             | Where                                                                                                                                                | Lines (with tests) |
| --- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| B1  | The sample-data job runner       | `features/integrations/worker.ts`, `features/integrations/fixture-delivery.ts`; its call in `features/cron/scheduler.ts` and the jobs route          | ~900               |
| B2  | Sample "optimizer"               | `features/optimizer/`                                                                                                                                | ~140               |
| B3  | Sample report digest             | `features/reporting/`                                                                                                                                | ~125               |
| B4  | Sample SVG pictures              | `features/rendering/`                                                                                                                                | ~510               |
| B5  | Sample weekly planner            | `features/planning/` except `guards.ts`, which the real strategy still uses (move it into `features/plan/strategy/`)                                 | ~400               |
| B6  | Other sample job handlers        | `features/competitors/references/worker.ts`, `features/brand/assets/worker.ts`, `features/ai/fixture-copy.ts`, `features/email/generation/worker.ts` | ~600               |
| B7  | The old draft flow's job buttons | `features/campaigns/workflow-actions.ts`, `workflow-data.ts` (the "generate copy / deliver / cancel" buttons on the old `/plan/draft/<id>` page)     | ~300               |

**The one check:** the old draft page (`/plan/draft/<id>`, `features/drafts/`) and the brand screens still have buttons that start these sample jobs. Before deleting, I confirm in the running app which of those buttons you can still reach, and remove the buttons with the jobs. If one of them turns out to matter, I stop and ask.

**What you will see afterwards:** nothing on your screens. The scheduled job does less work every minute.

---

## Part C. Pick one way to design emails (your decision)

Today four drawing methods live side by side:

| Method                                                                                        | Folder                                               | Size (with tests) | State (to-do list, 27 Nov)                                                          |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------- |
| **Coded blocks:** every section is live HTML from a block                                     | `features/email/blocks/`, `features/email/assembly/` | ~7,900            | **On.** This makes every email today.                                               |
| **Design studio:** AI designs each section, a browser turns it into a picture (D25, 15 Nov)   | `features/studio/` + 3 browser scripts               | ~16,700           | Off (`DESIGN_STUDIO`). The A vs B test has not started.                             |
| **Design engine:** copy a layout 1:1 in the brand's look (25 Nov, "three ways on one engine") | `features/email/design-engine/`                      | ~16,500           | Off (`DESIGN_LIBRARY_COPY`, `…_UPLOAD_COPY`, `…_SCRATCH`), several parts in review. |
| **Text email (letter)** (D26)                                                                 | `features/email/letter/`                             | ~5,400            | On. Its own format; keep.                                                           |

On 25 November you approved "three ways to design an email **on one engine**" (library copy, your own upload, scratch). That engine is the design engine. The design studio came 10 days earlier and does a similar job in a different way.

**My recommendation:** keep the design engine as the one way to make designed emails, keep coded blocks as the safe fallback, keep the letter, and **retire the design studio** (about 16,700 lines and 3 browser scripts). The parts of the studio the engine also needs (the brand's real fonts, the critic's checklist, the phone check) would move into the engine first.

**Options:**

1. Retire the design studio (my recommendation).
2. Keep both until the A vs B test is run, then delete the loser.
3. Keep everything as it is.

---

## Part D. Cut the documents down

Today an agent has to read 4–6 long documents before every task, and some of them disagree. That makes every task slower and causes mistakes.

| #   | Action                                                                                                                                                                                                                                                                                      | Lines         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| D1  | Move to `docs/archive/`, already marked "historical": `UI_REBUILD_SPEC.md`, `docs/DESIGN.md`, root `DESIGN.md`, `OWNER_JOURNEYS.md`, `USE_CASES.md`, `UML_DIAGRAMS.md`, `MASTER_HANDOFF.md`, `CLEAN_APP_DESIGN_RESEARCH.md`, `ROADMAP.md`, root `PRODUCT.md`, `GREY_RETENTION_DISCOVERY.md` | ~4,000        |
| D2  | Code comments that point at those files: replace each pointer with the one rule it meant, or remove it                                                                                                                                                                                      | ~30 files     |
| D3  | Split `BUILD_LEDGER.md` (5,157 lines): keep the current task table, blockers and the global decisions still in force; move finished task rows and the long handoff history to `docs/archive/`                                                                                               | ledger → ~500 |
| D4  | One reading order in `CLAUDE.md` and `AGENTS.md`: `BUILD_BRIEF.md` → `AGENT_MAP.md` → `PROJECT_TODOS.md` → `ARCHITECTURE_BLUEPRINT.md`. `VISION.md` stays as the original brief, with a note at the top saying which of its parts were replaced                                             | —             |
| D5  | Update the decision tables so they say what Parts A–C removed (for example "designer workflow: deleted", not "hidden")                                                                                                                                                                      | —             |

`docs/feature-register.json` (6,484 lines) is history, but the GitHub project sync still reads it. It stays until you decide whether you still use the GitHub project board.

---

## Part E. Merge overlapping folders (later, no new behaviour)

`features/` has 58 folders. Many do one job under different names. The goal is one folder per stage of the product, so a change is made in one place.

| New folder              | Folders merged into it                                                                                                                                                     |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `features/email/`       | `email-build`, `assembly`, `copy-qa`, `release-qa`, `fallback`, `blocks`, `block-library`, `letter`, `design-engine` (and what remains of `email-generation` and `drafts`) |
| `features/competitors/` | `inbox`, `intelligence`, `inspiration`, `library`, `references`, `email-import`, `email-uploads`                                                                           |
| `features/brand/`       | `brand`, `brand-profile`, `assets`, and the brand parts of `onboarding`                                                                                                    |
| `features/plan/`        | `strategy`, `planning/guards.ts`, `goals`, `offers`, `holidays`                                                                                                            |
| `features/learning/`    | `learning`, `learned`                                                                                                                                                      |
| `features/klaviyo/`     | `klaviyo-data`, `klaviyo-detail`, `klaviyo-push`, `results`, `connections`                                                                                                 |

This only moves files and fixes imports; nothing behaves differently. The diffs are big, so it goes one new folder per PR, and only after Parts A–C (no point moving code we are about to delete). It also fits well before the new Figma UI work starts.

---

## Part F. Database clean-up (after A and B)

Migrations on `main` go to the live database automatically, so nothing is ever deleted by editing old migrations. Instead:

- Write **one new migration** that removes the database functions only the deleted code used (for example the sample-data job functions such as `enqueue_copy` and `reserve_fixture_usage`), and the 21 database tests that test them.
- **Tables stay** for now. D3 said "keep the tables (no destructive migrations)". Dropping the designer and approval tables would delete their old rows for good, so that needs your separate OK.
- The `rls-migration-reviewer` checks the migration, and it is tested on a local database first (`supabase:reset` → `test:db`).

---

## Order of work

1. **PR 1:** Part A (designer, approval, empty admin pages).
2. **PR 2:** Part B (sample-data pipeline), after the button check.
3. **PR 3:** Part D (documents).
4. **PR 4+:** Part C, once you have chosen.
5. **PR 5:** Part F (database functions), after you have seen A and B working.
6. **Later:** Part E, one folder per PR.

Every PR: `pnpm verify` passes, the browser journeys pass, the code reviewer runs, and I tell you in plain words what changed.

## What does not change

- Each store only seeing its own data (database rules), safe retries, spend caps, and fake providers in tests.
- Anything you use today: Plan next 15 days, Create email, Inspiration, Brand, Results, Learned, Settings, Klaviyo drafts.
- Strategic segmentation (`features/segments/`) and Grey Observer.
- The old UI kit (`components/ui/`, still used by 35 screens) waits for the new Figma design instead of being deleted now.

## Where Parts E and F stand (4 December 2026)

**Part E is done.** Moves only; no behaviour changed. Each old folder kept its files and became a subfolder of its new home, so code that was side by side stays side by side:

| New folder              | Now holds                                                                                                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `features/email/`       | `build` (was `email-build`), `assembly`, `copy-qa`, `release-qa`, `fallback`, `blocks`, `block-library`, `letter`, `design-engine`, `generation` (was `email-generation`) |
| `features/competitors/` | `inbox`, `intelligence`, `inspiration`, `library`, `references`, `email-import`, `email-uploads`                                                                          |
| `features/brand/`       | `profile` (was `brand-profile`), `assets`, `onboarding` (the brand readers, moved whole), `data` (was `brand-data`, BDI-001)                                              |
| `features/plan/`        | `strategy` (with `plan-guards.ts`), `goals`, `offers`, `holidays`                                                                                                         |
| `features/klaviyo/`     | `data`, `detail`, `push` (were `klaviyo-data`, `-detail`, `-push`), `results`, `connections`                                                                              |
| `features/learning/`    | the learning code plus the `learned-*` files                                                                                                                              |

Every import, test path, workflow path filter and current document was rewritten; old migrations and `docs/archive/` keep the old paths as history. Checked: typecheck, lint, 4,475 unit tests, production build. Open pull requests that touch these folders will need their paths updated when they merge.

**Part F is done.** `supabase/migrations/20260914090145_drop_retired_functions.sql` drops 35 functions that only the deleted code called (designer, design studio, render, approval note, and the sample-data jobs for onboarding, plan, optimizer, results, reminders and delivery). It drops without `cascade`, so if anything still depended on one, the migration would fail instead of removing something else.

- Kept on purpose: `approve_copy`, `enqueue_cancel`, `enqueue_delivery`, `fixture_copy_preference` (GROS chat's `decide_chat_proposal` still calls them), `search_block_variants`, `fail_email_file_import`, and `fail_email_generation` (the old email rewrite pipeline is still tested as a whole by `scripts/test-email-concurrency.mjs` in CI).
- Database tests: 10 files that only tested the dropped functions are deleted (`rendering`, `email_previews`, `section_renders`, `render_grids`, `design_escalation`, `design_delivery`, `delivery_fidelity`, `optimizer_library`, `results_learning`, `planning`). `email_studio_waits` became `picture_waits` (the picture wait the email build still uses). Six others lost only the checks of dropped functions; `assets_onboarding` now seeds the brand kit directly instead of through the old fixture job.
- Tested on a local Postgres 16 with a small Supabase stand-in (Docker is blocked in this container): every migration applies, and 83 test files with 4,382 checks pass, except one timezone-name check that also fails without this migration (a Postgres 16 difference; CI uses Postgres 17). CI's `test:db` on the PR is the real check.
- New `retired_tables.test.sql` keeps the privacy rules of the kept tables covered (row security on, one read rule, no write rule, owner/admin only for revenue and learning, with real rows for four of them) and tests the two reporting finishers the live worker still runs (`finish_result_digest`, `finish_learning_job`), whose only tests were in the deleted files.
- Follow-up (reviewer): a few more functions now have no app caller but were left in place: `approve_copy`, `enqueue_delivery`, `enqueue_cancel`, `fixture_copy_preference` (GROS chat still calls them), `enqueue_render`, `enqueue_l1_delivery`, `enqueue_review_reminders`, `approve_optimizer`, `review_render`, `install_optimizer_fixture`, `retry_fixture_job`, `set_fixture_fault`, `confirm_fixture_sent`. Jobs they queue would fail safely (the worker fails unknown kinds). Drop them with GROS chat's old proposal kinds in a later migration.
- Not done: `lib/supabase/database.types.ts` still lists the dropped functions. It can only be regenerated with Docker (`pnpm supabase:types`); nothing calls them, so the extra entries are harmless.
- Tables stay until the owner agrees to drop them (D3).
