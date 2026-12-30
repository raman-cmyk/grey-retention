# GROS-INS-013 — Competitors shows only the connected competitors

Status: in review, 30 December 2026.

Owner request (30 Dec, on the live Competitors page): "Dont show all exemplary brands just connect competitors."

Owned paths: `features/inspiration/` (read-model, screen, browse-filters, brand-manager, tests), `tests/e2e/inspirations.spec.ts`, `campaigns.spec.ts`, `first-draft.spec.ts`, `scheduled-sweep.spec.ts`.

## What changed

- Undoes GROS-INS-ALL (#1176): the "All Exemplary brands" tab and its reader (`exemplary-read.ts`) are gone. `/inspiration` opens on Your competitors, the brands added in Manage brands. The brand menu lists only those.
- An old `?source=exemplary` link opens Your competitors. `?source=competitors` links still work.
- A store with no competitors sees "Add your first competitor" with an "Add a competitor" button (owner only) that opens Manage brands, next to "Explore your niche".
- Your niche and GROS best picks are unchanged.

## Not changed

No migration, no RLS, no AI prompt. Collecting emails goes on as before and every stored email stays, so niche designs and GROS can still use them.

## Checks

Format, lint, typecheck and the full unit suite run locally before the commit. The database and browser journeys need Docker, so they run in CI on the pull request.
