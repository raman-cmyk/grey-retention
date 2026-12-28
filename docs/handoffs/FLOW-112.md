# FLOW-112 — Finish the Journey tab

Date: 2026-12-28

- Status: review
- Branch/worktree: `claude/flow-112-journey-tab-1798487143` (on top of FLOW-111)
- Delivered: each circle on the Customer journey shows how many people are in the group, and the middle shows the open group in full with who is counted. Buyers is now First-time buyers, Repeat buyers and Best customers. New places: Pick your first product, Check in and ask for a review, Second order, Best customer, How is it going, Skipped a box. The text sizes the owner asked for (56, 28, 22, 20, 16, 14, 13) on every Flows page, and a 16px main menu on every page.
- How the groups are counted: first-time (one order), repeat (two) and best (three or more) ordered in the last 45 days; slipping away 45 to 180 days ago; lost 180 days to two years ago. Signed up: joined a list or agreed to marketing in the last 90 days and never ordered. Abandoners: cart or checkout in the last 30 days and no order since. Subscribers: started in the last two years and did not cancel after it. A group that could not be read in full, or whose event this store never sent to Klaviyo, shows no number: nobody cancelled and no such event look the same. One failed read loses only its own group. Orders from a second source count too, once per person and day. The circles count live flows when no group has a number.
- Changed contracts: see below. No prompt change.
- Migrations: none. `people` is stored inside `customer_insights.insights`.
- Tests: `features/journey/people.test.tsx`, `people-read.test.ts`, `journey.test.tsx`, `features/audiences/insights-live.test.ts`; browser test in `tests/e2e/journey.spec.ts`.
- Known issues: visitors have no number, because Klaviyo does not know people before they sign up. A store already read shows numbers after its next read, up to 12 hours later. Only the last two years of orders are read, so an older buyer who came back counts as new, and "no order yet" means none in two years. A store where nobody cancelled yet may show no number of subscribers, because Klaviyo may list that event only after the first one. The names of subscription events beside Recharge's were taken from public guides, not seen in an account. A person with two subscriptions who cancelled one is not counted as a subscriber. The new places have no Build yet.
- Next consumer: Build for the remaining places.

## Changed contracts

A flow has two places. `slotOf` is what Save and Turn on compare (`same-place.ts`) and did not change; `placeOf` is where the Journey page shows it, by who gets it (a rule asking for 2 or 3 orders ever) and when (a week or more after joining, shipping or subscribing). `SlotView.beside` names flows shown elsewhere that start like this one; Build is refused then, on the page and in `buildFlow`. The stage key `bought` is gone: `first`, `repeat` and `best` replace it. `customer_insights.insights` may hold `people` (totals only, no customer), written by the same claimed read; rows without it stay valid. `keepInsightsFresh` (`features/audiences/fresh.ts`) is the one way a page asks for that read. `.gros-flows` (`app/styles/gros.css`) scopes the Flows pages' type sizes; the shared classes keep theirs. The main menu is 16px on every page.
