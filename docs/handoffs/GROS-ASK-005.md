# GROS-ASK-005: a designed email about no product

Status: ready for review. Follows GROS-ASK-004.

## Why

GROS handles any campaign, but a designed email still needed one to three
products. An open day, brand news or a sale on everything may have none.

## What changed

- **Chat.** GROS asks for products only when the reader should see particular
  ones. By hand, the products card has "No products" (it stays a design) next to
  "Send a text email, without products".
- **Saved setup.** An own email (`messageOnly`) can be designed without a
  product. It needs a chosen design. His own discount over his max is refused
  before anything is made, with the reason.
- **Claude's design job.** `ownMessageOf(setup)` is his own words when the setup
  has no product. Then `campaign_direction.no_product` is set, `products` in
  `get_job` is empty, no approved angle is picked and the playbook has a
  paragraph for it. `lead_product_id` stays a stand-in, only to fill the field.
- **Checks.** For such an email only: his own prices, his own links on other
  sites, his own counts and his own discount within his max pass; any other
  promotion is still refused. The same when he saves, downloads or schedules it
  (`campaign-content.ts`, `campaign-checks.ts`). GROS does not open his page on
  another site to see if it works.
- **A lost product.** When every product he chose is gone, he is asked again; it
  never becomes an email about none by itself.

## Contracts

- `CampaignDirection.no_product?: true`.
- `needsProduct(input)` in `setup-contract.ts`; `isMessage` still means text only.
- `ownLinksIn` moved from the letter writer to `features/letter/own-links.ts`.
- Prompts: `client-claude-email-design` 2026-12-29.2, `gros-assistant` 2026-12-29.8.
- No migration.

## Limits

- Not tried with a real Claude design job, the live AI or a real Klaviyo account.
- A designed email that does show products keeps the old rule: a discount needs
  one of his codes, not only his words.
- The older v9 HTML path still needs a product; new designs do not use it.
