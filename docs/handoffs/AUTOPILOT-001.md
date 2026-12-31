# AUTOPILOT-001 — the Autopilot chat on Home

Status: merged (PR 1207). Owner request, 30 December 2026.

AUTOPILOT-002: the email under review is on the left and the questions in a 390px column on the right (`ChatSplit`), as he asked for every GROS chat. The Ask GROS bar stays below both.

## What the owner gets

When a store is on Autopilot, the chat on Home becomes its main place.

1. GROS reads the past campaigns and says what they showed (counted by code).
2. It shows every draft, one at a time: **It is final**, **Keep it in the strategy**, **Leave it to GROS**. He can change a draft right there. **Leave the rest to GROS** ends the review.
3. GROS plans the next 15 days, makes the emails, and lists what is coming, why, and what was sent. **Do not send** stops one.

## What goes out without asking

Only a draft he called final, and the campaigns GROS planned after the review. Before this task, Autopilot scheduled every finished draft; now the database refuses it (`autopilot_needs_yes`, `auto_build_candidates`, `queue_auto_reference`).

Limits: `KLAVIYO_WRITE_LOCK`, `KLAVIYO_MODE`, `KLAVIYO_DRAFT_PUSH`; one email a day; the store's weekly number in any seven days; closed days; real codes within the max discount, one offer in seven days; products in stock; engaged segments only; the delivery checks that already existed; credits. A design waits until it passed its checks. One he pulled back stays back.

"Final" is for the version he read (`autopilot_version`): when the words or pictures change later, GROS asks again. "Do not send" is for good: nothing takes that day, and a similar campaign is not planned again. A design he accepted although it failed its checks is asked about, not sent.

## Owned paths

- `features/autopilot/`, `app/api/v1/autopilot/`, `app/api/internal/autopilot/`
- `supabase/migrations/*_autopilot_runs.sql`, `supabase/tests/autopilot_runs.test.sql`
- `tests/e2e/autopilot.spec.ts`

## Shared changes

- `features/campaign-workspace/automation.ts` asks `autopilot_ready_cards` which designs may go out.
- `design-find.ts` (from `design-search.ts`), `product-moments.ts` (from `next-ideas-read.ts`) and `letter-paper.tsx` (from `letter-check.tsx`): the same code, now shared.
- `Conversation` takes `context`; with `intro` on Home its greeting and quick starts are hidden.
- `strategyAgentsFor` takes an optional time limit per call.
- `scheduled-jobs.yml` has one more step, `/api/internal/autopilot`; its time limit is 40 minutes.

## AI

`autopilot-planner` is in the admin prompt library. It runs only with `STRATEGY_AGENTS=on`; else the plan comes from the store's own ideas ("GROS suggests"), which are few. Text emails need `EMAIL_BUILD_AGENTS`; without a writer the campaign is not made and says so. Designs need the store's own Claude, connected; else GROS makes text emails. Admin prompts come from `features/autopilot-prompts/read.ts` (AUTO-PROMPT-001).

## Not tried

Live AI, a real Klaviyo account, a real Claude design made for Autopilot. Checked with made-up data on a local database.

## Known limits

- The worker runs every 30 minutes, and right after an answer.
- A design Claude does not finish before its day does not go out; nothing replaces it.
- A new campaign the owner makes himself while Autopilot runs needs one "final".
- Stores already on Autopilot: what waited in the queue is a draft again; what Klaviyo has already scheduled stays scheduled.
- Turning Autopilot on again asks about every draft that is not scheduled, also one he called final before.
- A kept draft whose product is sold out, whose event is over, or that promises a discount without a code is not made: GROS says so at "Your answers".
- Going back to Manual leaves already scheduled campaigns scheduled.

Also in PR 1214: the GROS-ASK-006 test in `features/campaign-workspace/screen.test.tsx` failed now and then (also on `main`, run 52869360743). Two buttons are called "Choose it myself", one while GROS thinks and one after the answer; the test now waits for the answer first. Only the test changed.
