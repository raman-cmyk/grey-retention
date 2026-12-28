# ONB-NEW-001 — The new onboarding, ten steps

- Status: review
- Branch/worktree: `claude/project-thread-eiondr`
- Commit(s): see the pull request.
- Owner request (28 Dec): build the rest of the designed onboarding and put it live.
- Delivered: every step and page of the design's onboarding on real records, never a timer or a made-up number. Text emails follow Words, the plan follows Growth, the catalog follows Products, and customer corrections go to the Brand book.
- Not built: "Make a clean photo" (paid image AI), guide videos (none exist; the six guides link to the real pages), separate loading screens for the plan, ads and final check, and age and gender bars (GROS has no such data; numbers from orders are shown instead).
- Changed contracts (28 December 2026): setup has ten steps; the old names (`store`, `klaviyo`, `brand`, `footer`, `discount`, `finish`) still open the right one. `setup_choices` (one row per workspace: the pages he confirmed, `letter`, `direction`) and `sold_out_promotions` (sold out products he promotes anyway) are written only through `save_setup_choice` and `save_setup_product_choice` (owner only). Never promote in setup is the same record as Hide on Brand (`products.owner_hidden_at`, UI-BRAND-9). An owner who finished setup before counts as having confirmed the new pages. `listCatalog` gives a sold out product he still promotes as stock unknown; when that cannot be read, the product waits for stock. `PlanGuidance.mix.basis` gains `owner` and `PlanGuidance.direction` is new: his own mix wins over the learned one, never over the calendar rules. `Store.letter` carries how text emails read; `renderLetter` takes `photo` and `button`. A founder may sign a text email by name and role only when the owner chose it, still never as a founder note. Prompts `letter-writer`, `brief-writer` and `calendar-planner` are version `2026-12-28.1`.
- Migrations: `20261230223000_setup_choices.sql`.
- Verification run: see the pull request.
- Known issues: the Figma worker files fail in this container for missing optional packages, as on `main`. A sample Klaviyo connection gives no products, so that page says so.
- Next consumer: "Make a clean photo" and the guide videos.
- Owned paths: `features/onboarding/setup-*`, `flow*.ts`, `landing.ts`, `choices.ts`, `mix-model.ts`, `voice-lines.ts`, `features/results/chosen-mix.ts`, `app/(gros)/setup`.
