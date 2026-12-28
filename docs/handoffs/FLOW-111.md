# FLOW-111 — Build Win back and Last try

Date: 2026-12-28

- Status: review
- Branch/worktree: `claude/flow-111-win-back-179848303615697` (on top of FLOW-110)
- Delivered: Build for Win back (templates "Win back, good to see you", day 90 and 97 after an order) and Last try ("Win back, last try", day 180 and 194). Emails are about the brand and a few of its products, without prices, codes or a goodbye. A new order takes the person out and starts the wait again. The flow's page and the Turn on question say how long it can take before anyone gets an email. A store's own flow with a wait GROS cannot measure (a date, a countdown) is not read as harmless: Save pauses and Turn on stops.
- Changed contracts: see below. The prompt text is unchanged (`2026-12-28.6`); its execution guide names the new flows.
- Migrations: `20261230230000_journey_win_back.sql` (kinds, and the wait limit from 90 to 210 days; renumber at merge if main has moved).
- Tests: `supabase/tests/journey_win_back.test.sql`; `save`, `step`, `built` and `journey-flow` tests; browser test in `tests/e2e/journey.spec.ts`.
- Known issues: "every time" is sent as 0 days, taken from Klaviyo's own Create Flow example, and has not been proved on a real account. A store's own flow counts only for the time of its first message: one that starts on day 0 and still writes on day 90, or starts on day 60 and still writes on day 180, does not stop Win back or Last try, so both could write around then. People who cancelled or got a refund still get these emails, because many refunds are only for a part of the order. A store that sends orders from two places is told so when it saves: the flow starts with one of them and stops on any. The design named the first template "Win back, what is new" with a text on day 104: GROS does not know what is new and makes no texts yet, so the name and the text are left out.
- Next consumer: the reorder reminder, which needs to know how long a product lasts.

## Changed contracts

`flowKinds` gains `winback` and `lasttry` (places `winBack` and `lost`). Both start with an order and stop on the next one, so `everyTime` lets every order start the wait again (`reentryDays: 0`, Klaviyo's 0 days); `journeyFlowBody` takes the start as a stop only then, and only when the first email waits. They know no product (`reader.product` null, like Welcome), so Save reads no order events for them. The longest wait is 210 days (5040 hours) in SQL, `flowStepSchema` and `journeyFlowBody`. A flow whose first email waits a week or more says on its page how long that takes.
