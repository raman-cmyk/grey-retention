# FLOW-110 — Build Thank you

Date: 2026-12-28

- Status: review
- Branch/worktree: `claude/flow-110-after-order-179847867911618` (on top of FLOW-109)
- Delivered: Build for Thank you (template "After order, how to use it"). Three emails: right away, day 4 and day 14 after an order: thank you, how to get the most from it, how is it going. They show the first product of the reader's order, without a price. The flow stops when the order is cancelled or refunded, if the store sends that. It can stand beside the store's own next order and win back flows; only another thank you is in the way.
- Also fixed, from the Klaviyo review of FLOW-108: a cart, checkout or browse flow is not saved when the store sends no orders, because it would not stop for buyers; checkout emails carry no price, because the event has a number in the shopper's own currency; `docs/KLAVIYO_WRITE_LOCK.md` item 9 now describes every flow.
- Changed contracts: see below. Prompt `client-claude-flow-email` is now `2026-12-28.6`, with its execution guide.
- Migrations: `20261230220000_journey_after_order.sql` (renumber at merge if main has moved).
- Tests: `supabase/tests/journey_after_order.test.sql`; `save`, `sending`, `step` and `packs` tests in `features/journey`; browser test in `tests/e2e/journey.spec.ts`.
- Known issues: a store whose subscription app records every renewal as Placed Order gets Thank you again after 30 days. Checking many flows that start with an order takes one read each, three a second (Klaviyo's limit); a store with dozens can be asked to click again. Which fields a real Placed Order event carries is read at save time and has not been proved on a real account. Tips must be true for every product, because GROS does not know at design time what was bought. A numeric price in a Left a cart email has the same currency weakness, for stores that sell in several currencies.
- Next consumer: Win back, last try. It starts 180 days after an order, so the 90-day limit on a wait (SQL, `flowStepSchema`, `journeyFlowBody`) has to grow, and the owner has to be told that the first emails go out after half a year.

## Changed contracts

`flowKinds` gains `order` (Thank you). An order starts several flows that belong together, so Save and Turn on ask `inTheWay` (`features/journey/same-place.ts`), which places the other flow by the day of the first message on every path (`firstMessages`, `slotAfterOrder`). A step GROS does not know is never read as harmless, unless it comes only after the days of this flow: Save pauses, Turn on stops, and both name the flow. `firstMessageHours` is now really the least over all paths, for the Journey page too. A recipe may have `stopEvents`, events outside the journey map that stop it (cancelled or refunded order). `reader.noPrice` says why no price may be in the email (`leavesPricesOut`, `cart_block.fields` without `price`): Thank you, because the reader paid, and Left checkout, because its event has a bare number in the shopper’s own currency. Build and Save refuse a flow that stops on an order when the store sends no orders, and Turn on refuses one whose filter in Klaviyo has no order in it. `recentStops` also leaves alone someone who just bought, because an order comes with a checkout; that is accepted.
