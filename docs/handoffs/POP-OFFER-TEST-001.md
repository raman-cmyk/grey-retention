# POP-OFFER-TEST-001: test one popup offer against another

Status: merged, 31 Dec 2026 (PR 1205). Asked by the owner: "test one offer against another offer. In pop-up, do that."

## What it does

- The owner opens a live popup and presses **Test against another offer**, picks a second offer the store may give, and presses **Start test**.
- New visitors are split in half. Each keeps the same offer. Side B sees the same popup with the second offer, gets the second code, and that code goes to Klaviyo (`GROS offer`, `GROS code`), so GROS's welcome email sends each person their own code. No split inside the flow is needed.
- The window shows visitors, sign-ups, and (from Klaviyo) orders and sales of the people who signed up on each side.
- The answer uses the same fair rules as GROS's own tests: 500 visitors a side, 7 days, 95% sure, 28 days at most.
- An answer never changes the popup. **Use 15% off** saves that offer as a change and opens the check screen; shoppers see it when he goes live.

## Rules

- Owner or admin only. Both offers are read again on the server and checked again in the database.
- A visitor who already saw this popup is not in the test, so closing it never brings a better offer.
- The second code is never in the page before a sign-up. If the server cannot read which side a visitor was on, it asks them to try again; it never answers with another offer.
- GROS's own tests stop when the owner starts one, and wait while it runs.
- Going live with a change ends the test. A second offer that ended stops it too.
- Not possible when Klaviyo shows the popup (GROS cannot split it).

## Owned paths

`features/popups/offer-test/*`, `app/(gros)/popups/[popupId]/offer-test/`, `supabase/tests/popup_offer_tests.test.sql`. Changed: `optimizer.ts`, `monitor.ts`, `public.ts`, `loader.ts`, `data.ts`, `experiment.ts`, `fact-words.ts`, `chat-facts.ts`, `tests-screen.tsx`, `features/gros/popup-results.ts`, one row in `editor.tsx`, one field in `page-model.ts`, the popup-optimizer cron route.

## Migration

`20261231235850_popup_offer_tests.sql`: area `offer` in `popup_tests`; columns `offers`, `started_by`, `orders`, `orders_read_at`, `orders_tried_at`; `popup_signups.offer_test`, `offer_test_arm`; new commands `start_popup_offer_test`, `stop_popup_offer_test` (members), `finish_popup_offer_test`, `popup_offer_test_promise`, `claim_popup_offer_orders`, `save_popup_offer_orders` (server only). Types not regenerated: the popup code uses `untyped(db)`.

## For the other tasks

- Popup editor redesign: `OfferTestEntry` in `offer-test/entry.tsx`; its data is `offerTestLine(own tests)` or `readOfferTestLine`.
- A/B tests section: `readPopupTests(db, tenantId)` in `offer-test/read.ts` gives every popup test in the agreed `AbTest` shape. Move the types to `features/ab-tests/contract.ts` when it is on main.

## Checked

Unit tests, the full list of migrations and the popup pgTAP files on plain Postgres 16, and the screens in Chromium with sample data.

## Limits

- Not tried on a real store, real Klaviyo or a real phone.
- Orders need Klaviyo with a Placed Order metric, are read at most every six hours, and are shown only when everything could be read.
- A store's own welcome email sends its own fixed code unless it uses `{{ person|lookup:'GROS code' }}`; the window says so. A GROS welcome flow made before 27 Dec 2026 also has a fixed code and must be made again.
- The first side may be "No offer"; the second must be a real offer.
- "Use" gives the offer to every new visitor and drops other shopper groups' offers, as choosing an offer in the editor does.
