# FLOW-NOTES-001 — Notes for Claude never show to the store owner

- Status: review
- Date: 2026-12-29
- Branch: `claude/flow-notes-001`
- Owned paths: `reportedProblems` in `features/journey/built.ts`, `built-screen.tsx`, `change-panel.tsx`, `storeFontFixer` in `features/client-design/flow-brand.ts`, `finish` in `features/client-design/engine.ts`, their tests
- Owner request: "why is it showing these texts, Use the store’s own font first in every font-family … Not needed to show here at all".
- What was wrong: the page of a built flow showed every open point of a draft (`reference_campaigns.error`), and those are written for Claude.
- Delivered:
  - Above the email only what Claude itself reported to the owner shows (`client_design_jobs.problem`, such as a missing product photo), with "Needs your look". A draft that only has open points for Claude says "Not finished yet", with no text above it. "Continue in Claude" stays.
  - A wrong font no longer holds a flow email. GROS puts the store's font first and takes unknown fonts out, in the preview and in the saved email. Not when the owner asked for another font, and not for a store without a known font. Colours are still checked and sent back to Claude.
- Changed contracts: `finish` takes the whole design, because the sections must stay equal to their part of the email. `BuiltFlowScreen` has an optional `reported`.
- Migrations: none.
- Known limits: a draft saved before this keeps its open point until Claude previews or submits it again. Talk to GROS still knows the open points and answers in plain words when the owner asks why an email is not ready. The campaign pages were not changed.
