# FLOW-JOURNEY-001: the customer journey shows people, and remembers where you were

Status: in review. Owner request of 29 December 2026 on the live Flows page.

## Owned paths

`features/journey/` (journey screen, last-stage, people, people-read, map, slot-icons), `app/(gros)/journey/page.tsx`, `features/audiences/insights-live.ts`, `lib/providers/klaviyo/customers.ts`.

## What changed

- **No square on a clicked part.** It was the outline of a link that is loading. The circle now fills at once instead. Keyboard users still get a round focus mark.
- **Back returns to the same part.** The part last opened is kept in a session cookie (`gros-journey-stage`, only for `/journey`). An address with `?stage=` still wins.
- **Circles show people, never flows.** Without a count a circle shows an icon, and one line under the journey says why. Live flows are said in words below it ("2 flows live"), and the number is the same as the rows below.
- **"Bought" is in the middle of the journey.**
- **The count is far more likely to finish.** Orders are read in 4 parts of the two years at once (`readLongHistory`), the read may take 60 seconds (was 35), the journey's own events are read together and before the clicks, and a busy Klaviyo on older orders only shortens the history.

## Migration

`20261231080000_insights_people_sooner.sql`: a stored read that could not count the buyers may be done again after 1 hour, not 12. Replaces `claim_customer_insights_read` only. pgTAP: `customer_insights.test.sql`.

## Contract changes

- `customerEventsPath` and `readCustomerEvents` take an optional `until`.
- `StageView.live` counts all live flows of a part, not the places that have one.
- `/audiences` has `maxDuration` 120 (was 60), for the longer read.

## Limits

- Visitors never has a number: Klaviyo does not know people who did not sign up.
- Everything is GET only. Not tried with the owner's own Klaviyo account: his real numbers were not seen.
- Numbers appear after the next read, so the first visit after the release may still show icons.
