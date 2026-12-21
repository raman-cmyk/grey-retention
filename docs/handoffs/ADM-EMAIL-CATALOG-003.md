# ADM-EMAIL-CATALOG-003 · Release check, copy briefs and one niche per brand

## Why

After ADM-EMAIL-CATALOG-002 the live library (about 360 Figma designs) still had three faults:

- About 30 of 51 "product drop" labels were everyday product emails. Rewording the type rules did not fix it.
- Undesigned copy briefs written for designers (labels such as [Logo] and [Header], designer notes) were saved as designs.
- One brand got many niches (up to 20 for one apparel brand), because the labeller sees one email at a time.

## What changed

- `contracts.ts`: three new answers. `announcesRelease` is a strict yes/no: does the email say something is new, coming, live or limited? `secondType` is the best type that is not product_drop or launch. `isCopyBrief` marks briefs, wireframes, placeholder drafts and blank canvases. `withReleaseCheck` saves `secondType` when the model chose product_drop or launch but answered no. Labels saved before this change (no answer, null) keep their type.
- `agent.ts`: prompt version `2026-12-21.4` asks both questions. A finished design that only shows Klaviyo's dynamic product block is not a brief.
- `data.ts` and `references.ts`: copy briefs never show in the admin library, its search or the client reference picker, and cannot be opened as a reference.
- Follow-up: the ranked-search RPC and the setup submission recheck in SQL do not yet exclude briefs; the app filters them first.
- Migration `20261221110000_admin_email_catalog_brand_niche.sql`: `align_admin_email_catalog_niche(brand)` (service role only) gives every email of a brand its most common niche once the brand has three labelled emails. Brands match without case, accents, spaces or punctuation. It needs at least two emails agreeing, never counts or changes copy briefs, and changes only the niche and the most specific niche tag with `jsonb_set` (ranking reads the saved niche first).
- `worker.ts`: calls the alignment after saving a label that is not a brief.

## Checks

- Unit: release check (yes keeps drop, no uses the second type, a release second type becomes other, older labels kept), brief flag and older labels, worker calls the alignment.
- pgTAP: alignment fixes the odd niche across brand spellings and is service only (plan 17).
