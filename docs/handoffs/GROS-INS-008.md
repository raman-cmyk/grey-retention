# GROS-INS-008 — Stable Inspiration brand filter

Status: review. Owner/task: codex/fix-inspiration-brand-filter.

The production walkthrough confirmed original previews, search/recovery, design filtering, 375px preview width, gallery navigation, and the campaign handoff. Brand selection returned to All brands during live selection checks, so the previous completion claim needed this correction.

Capture the chosen domain directly in the change handler and navigate with that exact value. Keep the native selection visible during navigation; reset it from the URL when navigating Back. Search, collection, format and pagination rules remain unchanged. Preserve the existing server validation and workspace/Observer approval gates.

Regression checks cover a selected brand remaining visible before the route updates, restoring Back state, clearing a brand while keeping typed search, and applying/clearing a brand in the desktop/phone browser journey. No dependencies, migrations or provider changes.

Verification: 74 focused Inspiration tests pass, along with typecheck and focused lint. The regression covers native selection persistence, Back, collection switches and clearing while keeping typed search. The desktop/phone browser journey now checks the chosen brand in both the address and selector, then clears it. CI and production verification follow publication.
