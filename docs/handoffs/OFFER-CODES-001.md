# OFFER-CODES-001: GROS makes discount codes itself

Status: in review (built on PR 1182, CAMP-SEQ-PLAN-001)

Owner, 30 December 2026: "yes i think gros should be able to create discount codes on its own". It answers the question whether GROS may make a code in Shopify itself, after his yes. It changes D2 and VISION rule 1, where Shopify was read only.

## What the owner sees

- **Send an email** and **Launch a sequence**: the code question has "Make a new code" when his Shopify store is connected with its own key. The card shows the name, the percent and the last day. He presses "Make this code"; the code works in his store and is chosen for the email.
- When he asks for a new code in words, the card opens filled in: GROS proposes a name, and the percent and last day only when he said them.
- **Ask GROS**: "make me a code for 15% off" gives one button that says all of it.
- Not connected: "Add a code" stays as it was, with a link to connect Shopify.

## Rules in code

- Only `discountCodeBasicCreate` can be sent (`isStoreChange` in `lib/providers/shopify/documents.ts`), next to the fixed reads. Nothing can edit, end or delete anything.
- A code is a percent off the whole store, for every customer, once per customer, starting now, not combined with other discounts.
- `makeDiscountCode` (`features/offers/actions.ts`): owner or admin, never above the max discount or the margin floor, all checked before Shopify is asked.
- A code name exists once in a store, so pressing twice never makes two. After an unclear answer the store is read; the very same code counts as made (`lib/providers/shopify/make-code.ts`).
- A key without `write_discounts` keeps working for reading; the owner reads how to add it.
- The model never makes a code. In Ask GROS code checks that he typed the percent himself.

## Limits

- Only the store's own key can make codes. Signing in with Shopify only reads.
- Percent off only: no money off, free shipping, or codes for some products or customers.
- Ending a code is done in Shopify. "Remove" in Settings only stops GROS using it.
- Not tried against a real Shopify store or the live AI. The input was checked against Shopify's own schema on 30 December 2026.

## Owner steps

1. `SHOPIFY_MODE=live` in Vercel, if it is not set.
2. In Shopify's Dev Dashboard: an app version with `read_products`, `read_discounts` and `write_discounts`, released and approved on the store.
3. Connect it in Settings, Connections.

## Owned paths

`lib/providers/shopify/`, `features/shopify/make-code.ts`, `features/offers/actions.ts`, `features/campaign-workspace/{add-code,send-chat,send-brief}`, `features/gros/{agent,code-offer,save-code}`, `tests/e2e/shopify.spec.ts`.

Migrations: none. Contract changes: `ShopifyStore.change` (optional), `HeardEmail.new_code` (optional), setup option `storeCodes`, prompt `gros-assistant` 2026-12-30.9.
