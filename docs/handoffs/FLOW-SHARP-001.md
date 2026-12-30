# FLOW-SHARP-001: the offer in Win back, and sharp designs

**Status:** ready for review. No migration, no new dependency.

**Owner's words (30 December 2026):** "why didnt it give offer", "its using this ai'sh pills everywhere, ask it not to do that", "make the design more sharp less ai".

## Why there was no offer

By plan. The recipe gave a discount to the second Win back email only; the first one was told "No discount". Which codes a real store has was not looked at.

## What changed

- **Offer** (`features/journey/recipes.ts`): both Win back emails carry the store's own code. The first takes the lowest that fits, the second the highest. Never made up. Flow templates changed in the admin keep their own steps.
- **Told to the owner** (`missingOffer`, `missingOffers`, `NoDiscount`): an email that should have a discount and has none says so on the flow page, with the code that fits now or a link to Brand, Offers. Nothing shows when it cannot be read.
- The note looks at the saved email itself and is hidden once a flow is saved in Klaviyo.
- **Sharp** (`features/client-design/sharp.ts`, called by `finish` in the engine): flow emails lose every round corner above 4px and every box shadow; real circles stay. Campaigns copy a design, so only small text elements (buttons, tags, 60 characters or less) are squared. Skipped when the owner asked for round shapes. Preview and draft get the same HTML; `made_sharp` in `preview_design` reports the number.
- **Playbooks**: a "sharp, never AI-looking" part in the flow and campaign playbooks (versions 2026-12-30.1), and guides in the prompt library. The simple styles Clean and Colorful no longer ask for round shapes.
- `style-edits.ts` holds the in-place style edit that `email-fonts.ts` had for itself.

## Limits

- Not tried with a real Claude. Corners in a style element or inside a picture are not changed.
- Emails already made stay as they are until they are changed or built again.
- A playbook edited in the admin keeps its own text; the code step works anyway.
