# AUTO-RELOOK-001: Autopilot looks again after a manual change

Status: in review (2 January 2027). Owner request, 2 January 2027: "while in Autopilot mode, any manual change that is made, now Autopilot will have to relook what has been done and will need to readjust its strategy, if needed".

## What it does

- Every visit of the Autopilot worker compares the calendar with what it saw last time (`autopilot_runs.seen`). It finds campaigns the owner added, moved, took out, stopped or edited (words, links, pictures, sections or audience of a design), in GROS or in Klaviyo. Its own work is not a change.
- After a change it plans again at once, not tomorrow:
  - Code first: a GROS campaign on the same day, in a week above the store's number, or with an offer within seven days of his offer is taken out.
  - Then the planner sees his changes and may take back three more that no longer fit, and plan others.
- What the owner made, moved, edited or scheduled himself is never touched, also after he turns Autopilot off and on, nor a campaign for today or tomorrow. The day of his own draft stays free of GROS campaigns until he skips it.
- One already scheduled by Autopilot is pulled back in Klaviyo with the existing pull back steps. Less than three hours before sending it stays. One that could not go yet (busy, or the pull back failed) is tried again on the next two visits.
- Home says it in a few words for two days: "You moved X. I changed my plan." with what went out (and why) and what is new, or "My plan still fits."

## When

A change in GROS brings the next visit forward to two minutes later (`nudge_autopilot`), so several changes are one look. The visit itself starts when he opens Home or with the scheduled run (every 30 minutes). A change made in Klaviyo is seen after GROS's next read of Klaviyo.

## Migration

`20270102000300_autopilot_relook.sql`: `autopilot_runs.seen`, `.nudged_at` and `.relook`, the answer `replaced` for `autopilot_items`, `adjust_autopilot_plan` (worker, under the lease) `nudge_autopilot` (owner), and `save_autopilot_run` replaced so a change made during a visit is not forgotten.

## Contract changes

- `PlanInput.changes` and `.coming`, the planner's answer has `take_back`; prompt version `2027-01-02.1`, guide updated.
- `AutopilotView.relook`.
- `gatherPlan`: a campaign with a card counts on the day of its card, no longer also on the day in an older Klaviyo read.

## Owned paths

`features/autopilot/{hands,relook}.ts`, and small changes in the other files there. One call to `autopilotLooksAgain` in the move, delete, schedule, pull back, design edit and new campaign actions.

## Limits

- Each look that finds a change is one more AI plan.
- A campaign taken out stays as a draft on Campaigns; it is never sent by itself.
- A new subject typed in Klaviyo itself is not seen; a new day is.
- Plans that exist only in a chat are not seen by the worker (as before).
- Not tried with live AI or a real Klaviyo.
