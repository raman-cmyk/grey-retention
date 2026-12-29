# MAKER-001 — The Variant maker's answer format is one Google should accept

### 2026-12-29 — MAKER-001 — a smaller answer format for `variant-maker`

- Status: review
- Branch/worktree: `claude/focused-cerf-cz78uf`
- Owned paths: `features/intelligence/maker.ts`, the limits in `features/intelligence/variants.ts`, the batch failure rule in `features/inbox/variants.ts`, the `variant-maker` guide in `features/admin-console/prompt-guides.ts`, and their tests.
- Found in production (read only, counts and codes): from 16 to 29 December all 440 `variant-maker` calls that reached Google ended with `rejected_request:http_400:schema_rejected`, at no cost. None ever succeeded.
- Cause: Google turns the format into a grammar and writes a counted list out once per item. Three counted lists stood inside each other (6 rows × 4 columns × 8 slots), so one slot with its 7 settings was written out up to 192 times. Counted this way the format had about 7,600 parts; the formats Google accepts today have at most about 280, also with counted lists that are not nested as deep. Google's guide also names optional fields, and this format was the only one with several (6).
- Delivered:
  - The format has no list counts, no number ranges and no optional fields: 64 parts. A slot is written with all its settings; `madeVariantSchema` keeps those its kind takes and drops the rest, as before.
  - `madeVariantSchema` is exactly as strict as it was. Its limits now have names (`specLimits`), and the instructions say each one in words, because the format no longer does.
  - The prompt version is `variants-v2`. The library entry takes its words from the agent itself; its guide says where the limits are checked. No admin edit of this prompt existed, so none is lost.
  - `maxOutputTokens` is 2,000 (was 1,500), since every slot is written out in full.
- Retries: a refused request uses up one of the job's four tries, then the job fails and one ops task says so. In production no section was refused more than four times. One gap is closed: when another section of the same batch met a rate limit or a spent budget first, the job went back without using a try, and that mix could repeat for ever. Now the refused request decides. Tests: `features/inbox/variants.test.ts` and `supabase/tests/block_variants.test.sql`.
- Changed contracts: new export `specLimits` in `features/intelligence/variants.ts`. Nothing stored changes: `variants-v1` in the database is the version of the library's placement, not of this prompt.
- Migrations: none.
- Verification run: format, lint, typecheck and production build pass. Unit tests: 9,699 passed, 1 failed. The one that failed (`features/figma-design/clone-agent-estimate.test.ts`) also fails on `main` inside a Claude session, because it reads the session's `AI_DEFAULT_PROVIDER=fake`; without that setting it passes, as in CI. The new database checks passed against the real job functions on a small local Postgres; the whole pgTAP suite runs in CI (no Docker here).
- Known issues:
  - The format was not tried on the real AI: no paid AI from the build session. The first `variant-maker` rows with version `variants-v2` in `agent_runs` show whether Google accepts it.
  - Answers are longer than before, because each slot carries every setting. They should fit in the 10 seconds a call gets; `timeout` in the first runs would say otherwise.
  - 11 jobs had already used their four tries before this change and stay failed. The 60 jobs still waiting are tried by themselves. Giving the 11 their tries back is a small production change that needs the owner's OK.
- Next consumer: the block library (CI-002).
