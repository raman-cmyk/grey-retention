# GROS-SMART-009: the segment maker understands more of what owners ask

Status: built and tested on fakes; not tried with the live AI or a real Klaviyo account.
Lane: AI. Branch: with GROS-SMART-002 to 008.
Owned paths: none new; `features/segments/`, `lib/providers/klaviyo/described-segment.ts`.

## Why

Checked against sentences owners type. These were refused:

- "People who left something in their cart": no rule existed.
- "Everyone who bought a candle", in a store with more than 10 candles: a rule could name 10 products. In a store with more than 200 products GROS did not even see all candles.
- "Everyone", "my best 10%", "who should I send to?": refused, without a hint of what would work.

## What changed

- New rule `cart`: put something in the cart or started to check out in the last N days. "Left something in the cart" is that rule and no order in the same days (30 when he names none). It works with Klaviyo's Added to Cart, Started Checkout or Checkout Started (Shopify's name); a store with none of them is told so before anything is made. The rule for people who did not buy stays: an email goes only to those who opened or clicked in the last 90 days, and he sees that rule.
- A rule names up to 50 products. He reads "any of 24 products (… and 18 more)". Products that share a word with his description are shown to GROS first.
- When a part cannot be done, the box says which part and a description he can type instead: "GROS cannot rank customers. Try: “people who spent at least $300 in all”". The box does not make it by itself.
- "Everyone" on email is people who opened or clicked in the last 90 days, as the app already requires. On SMS it is refused with the reason.
- A question gets a suggestion, never a segment he did not describe.
- Works in every place with the AI icon, and in the Send an email and Launch a sequence chats.

## Contract changes

- `SegmentRule` has `cart`; `mostProducts`; `SegmentMetrics` and `StoreMetrics` have `addedToCart` and `startedCheckout`. No migration, no screen change.
- Prompt library: `segment-describe` 2026-12-30.1, guide updated.

## Limits

- "Did not order in the same days" also leaves out someone who ordered first and left a new cart later in those days.
- The product in the cart, a city, a discount code used and a rank are not possible; the box says so.
- Klaviyo's answer to the cart rule was not tried live. It has the same shape as the "looked at a product" rule.
