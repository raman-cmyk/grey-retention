# CAMP-MONTH-001: Plan my month as a full page, with the plan beside the chat

Status: ready for review.

Owner, 30 Dec 2026: no "Nothing sends until you approve"; an offer explained in plain words, understood and tested at once; a full page; winners always shown; a key date added without leaving the page; a mix of sales and education; a smart GROS that asks only what is missing; the plan big on the left and the chat phone-size on the right; a design for every email until the month is done.

## What it does

1. **Set up.** Emails per week, mix (`month-mix.ts`), offers, products, key dates, past winners (best sellers of the last 90 days first, then older ones), notes.
2. **Offer in plain words.** Agent `month-offer-reader` only reads his words (`month-offer.ts`). A percent or code counts only when he typed it. The rules then check it against his limits, his list and the store (`features/shopify/test-code.ts`, read only). "Tested" is shown only when Shopify answered.
3. **Planning.** GROS gets everything he set up and must plan in the same answer, with one question at most (`features/gros/agent.ts`).
4. **The list** (`month-board-panel.tsx`): change, add or take out an email. His change is saved in the same chat, so GROS and the list always read one plan. A change of a plan that waits still waits; a change of an approved plan stays on the calendar (`month-board-actions.ts`).
5. **Approve plan** is the main button of the list (PLAN-APPROVE-001). It opens the designs.
6. **Designs** (`month-designs.tsx`): a different design for every email, "Change design", then "Create N emails". Each email uses the normal setup `save` and `build`; an email that is made is never made twice (`month-create.ts` asks with the same id for the same email, and waits when many were started at once).

A save or an approval names the version of the plan it was made on (`plan-version.ts`). When GROS or a second tab changed the plan first, nothing is written over and the page asks to look again. A segment, product or offer that is not in the store is named as a problem, never swapped for another.

## Contracts

- `campaignPlanSchema`: optional `kind`, `products`, `offer`, `audience`, `design_words` on a planned email.
- Setup ops `winners` and `monthOffer`.
- `Conversation` has `panel` and `panelLabel` (uses `ChatSplit`).
- No migration, no new dependency. Prompts are in the admin library.

## Limits

- An email made from another brand's design still waits for the owner's Claude: the page gives the links one after another.
- An email renamed after it was made shows as new in the list.
- An older page of a long chat shows the plan, but it can't be changed there.
- Not tried with the live AI, a real Shopify store or real Klaviyo.

Tests: `month-*.test.ts`, `tests/e2e/month-board.spec.ts`, `tests/e2e/plan-approve.spec.ts`.
