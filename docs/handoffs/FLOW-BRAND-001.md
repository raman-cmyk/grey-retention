# FLOW-BRAND-001 — A flow email is always in the store's own brand

Date: 2026-12-29

- Status: review
- Branch: `claude/flow-brand-001`, from `main` at `251b4fe`
- Owned paths: `features/client-design/flow-brand.ts`, the font choice in `flow-fonts.ts`, the flow parts of `engine.ts`, `mcp.ts` and `skill.ts`, steps 3 and 7 of the playbook in `features/journey/step.ts`
- Owner request: a design pack can come from any brand and is only a reference for the standard of design. The email must be built from the store's own colours and branding, with a guarantee.
- Before: only the playbook said so. Nothing in GROS looked at the colours or fonts of a flow email, and the playbook asked for the pack's kind of headline letter.
- Learned from a pack: number and order of sections, change of layout, hierarchy, photo crops and subjects, words over pictures, shapes, spacing, size, weight and alignment of headlines, shape of buttons.
- Always from the store: colours, font, logo, photos, products, words, facts, offer.
- Check (`checkFlowBrand`, on every preview and submit of a flow email): each colour in the HTML is one GROS knows of the store (the four in `store.brand`, or another in `brand_kits.colors`), a lighter or darker shade of one that leans the same way, or black, white or a neutral grey; the main colour is used; the store's font is first in every `font-family`. An email that fails is saved as a draft with open points, as for every other check. The GROS footer is not looked at.
- Exceptions: colours or fonts the owner asked for in a change request; Georgia in a simple GROS style; GROS's open serifs only for a store without a known font.
- `get_job` has `flow_step.brand_look` (the four colours by their job, and the others). `flow_step.fonts` lost `common`, and `headline_serifs` is empty when the store has a font.
- Not caught: colours inside a photo or a picture Claude uploads, a layout copied too closely, and the pack brand's name in the words. Those are playbook rules and Claude's own review. Wrong colours in GROS's own brand page give an email in those wrong colours; without any, the neutral defaults count as the store's.
- Prompt `client-claude-flow-email` is version `2026-12-29.3`: an admin edit of an older version has to be made again.
- Migrations: none. Campaigns are unchanged.
- Tests: `flow-brand.test.ts`, `flow-fonts.test.ts`, `flow-submit.test.ts`. A made-up store's email was built by hand to the new rules, rendered and passed the brand check. The connector was not run with a real Claude or a real store.
