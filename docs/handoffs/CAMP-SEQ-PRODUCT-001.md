# CAMP-SEQ-PRODUCT-001: real products in Launch a sequence

- **Status:** built, waiting for the owner's OK to merge.
- **Owner decision (29 December 2026):** the typed Product box leaves the first step; products are picked in Info from the Klaviyo catalog with photos, and GROS does not ask again.

## Owned paths

- `features/campaign-workspace/sequence-products.tsx` (new), `sequence-planner.tsx`, `setup-panel.tsx`, `setup-prepare.ts`, `setup-defaults.ts`, `sequence-cards.ts`, `sequence-cards-read.ts`
- `app/styles/campaigns-reference.css`

## Delivered

- Pick has no Product box. Info lists real products, best sellers first, with photo and title; search when there are more than six; up to three. The product pushed first on Brand leads, then best sellers; the first one is on to start with and can be changed.
- Products still loading: Next waits. Not readable: the reason, Try again, and Next still works (the setup form asks instead). None ready: a link to Products.
- The setup form after the planner names the products picked and lists them only on Change. It still asks when none came along, when a picked one is gone, and for saved drafts.
- With no launch details, the setup's brief starts as the sequence and product names.
- Launch details takes 300 characters for the owner, as the setup already did; longer text was refused after Review before.
- Sequence cards: add-ons (`isNonProduct`) and `.svg` pictures are left out of the store photos.

## Contracts, migrations

- `setupOptions().products[]` has an optional `image` (https only) and `pushedFirst`. No migration. No AI prompt changed.

## Known issues

- The staff route (chat) has no picker: GROS asks for the product there.
- A real product whose own photo is an icon in jpg or png still reaches the cards. Hide it in Brand, Products, or set the card picture in Admin, Sequence cards.
- Local checks: unit tests, build, and the campaigns, modal and sequence card browser tests pass; Figma worker tests cannot run locally (packages missing), CI runs them.
- Checked with sample products only, not with a real store.

## Next consumer

- None.
