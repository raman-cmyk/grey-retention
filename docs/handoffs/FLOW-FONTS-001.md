# FLOW-FONTS-001 — Creative fonts beside the brand font

- Status: review
- Date: 2026-12-29
- Branch: `claude/flow-fonts-001`
- Owned paths: `features/client-design/creative-fonts.ts`, `email-fonts.ts`, `flow-fonts.ts`, the font part of `flow-brand.ts`, `finish` in `engine.ts`, `keptFonts` in `features/journey/flow-pack.ts`, both design playbooks, their tests
- Owner decision (29 Dec 2026): the brand font everywhere makes designs bland. "each flow can use 2 creative fonts from the pack, and for campaign, the design it is stealing from same it can steal 2 elements, for steal a design we have to match most of the elements, but for flows not so". "2 elements" is read as two fonts.
- Delivered:
  - Reading text and buttons are always in the store's font. Headlines and small accents may use up to two creative fonts, the same ones through a whole flow (the first emails made set them). For campaigns they come from the stolen design.
  - `creativeFonts` is the approved list: 33 open Google fonts, each with a backup for mail apps that load no fonts. `closestCreative` maps known paid fonts to the nearest one.
  - `settleFonts` puts every font right by itself, in the preview and in the saved draft, for flows and campaigns. A font never holds an email. `preview_design` tells Claude what changed (`fonts.changed`).
  - Both playbooks ask for bigger size steps, tight lines, mixed weights and italic words, with sizes that still fit in the backup font.
- Changed contracts: `finish` returns `{ input, fonts }`. `get_job` gives `fonts` (campaigns) or `flow_step.fonts` (flows): `brand`, `creative`, `most_creative_fonts`, `already_in_this_flow`, `rule`; `headline_serifs` is gone. `FlowEmail` has `fonts`. Campaign checks accept the GROS font style element. `checkFlowBrand` checks colours only.
- When the owner asked for a font in a change request, GROS leaves the letters as they are.
- The weight check of a design now weighs the email as it is saved, with GROS's footer and fonts (`weightProblem`).
- Migrations: none.
- Known limits: Gmail and Outlook load no web fonts, so they show the backup. Not tried with a real Claude. Emails already saved do not change until they are designed again. When two emails of one new flow are designed at the same moment, the second to save can be asked to preview once more, because the flow's fonts were just set by the other.
