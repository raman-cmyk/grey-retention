# FLOW-118 — Change the timing of a flow by chat

Date: 2026-12-29

Built as FLOW-117; that number went to other flow work on `main` first.

- Status: review
- Branch/worktree: `claude/flow-117-timing-17985289339822`, from `main` at `ff82ce38`, merged with `9f45524c`
- Owned paths: `features/journey/**`, `textJob` in `features/client-design/engine.ts`, `lib/providers/klaviyo/journey-flow.ts`, the migration and tests below
- Owner request: "Change timing by chat".
- Delivered: in the chat beside a message of a flow GROS built, the owner says "send the second email after 2 days" or "remove the last text". GROS does it at once, says what it was before, and has Undo. Two new ideas to click: a later time that really fits, and "Remove this email" (never for the only email).
- How GROS understands it: fixed sentences in `ask-time.ts`, no AI and no cost. A sentence has to be about time from its first word to its last. Everything else goes to the owner's Claude as before. When it is not clear (a weekday, an hour of the day, "remove it", a time together with a change of words) GROS changes nothing, keeps the owner's words in the box and says how to ask.
- Times are after the start of the flow, as the page shows them. "2 days later" and "2 days after the first email" are counted from there.
- Rules (`timesProblem` in `times.ts`, also asked again at Save): messages keep their order and never go out together; one email stays; a text about a cart or checkout goes out within 48 hours (US carriers); a flow with recent stops ends within 30 days (Klaviyo's filter); 210 days at most; a back in stock email never waits; the first message stays in the days that make it this flow on the Journey page.
- Changed after reviews: "move it back 2 days" and "by 2 days" are later than now, not 2 days after the start; the page sends the times it showed (`seen`), so an old page never moves or removes another message; "after the order" counts only in a flow that starts with an order; a sentence that is surely about time but not clear gets an answer, not a job for Claude; a text that was taken out is no longer shown to Claude as one of the other texts (`features/client-design/engine.ts`).
- Changed contracts: see below. No new prompt.
- Migrations: `20261231060000_journey_flow_times.sql` (renumber at merge if main has moved).
- Tests: `times.test.ts`, `changes`, `built`, `save`, `packs` tests; `lib/providers/klaviyo/journey-flow.test.ts`; `supabase/tests/journey_flow_times.test.sql`; the texts journey in `tests/e2e/journey.spec.ts`.
- Known issues: only English sentences are understood. Words that were already written stay when the time changes; GROS asks the owner to read them once more. A flow that is in Klaviyo cannot be changed here. Nothing ran against a real Klaviyo account; the first approved live test should include an email that waits hours and minutes, because Klaviyo's schema does not say what `secondary_value` counts.
- Next consumer: adding a message by chat, and changing a flow that is already in Klaviyo.

## Changed contracts

`journey_flow_messages.removed_at` and `removed_status`: a message the owner took out keeps its row and its `position`. So `position` is the place in the flow's plan and can have gaps; "Email 2" on the page comes from `messageName`. `journey_flows_built` and `claim_journey_flow_save` leave such a message out, and the first returns `texts`: the flow was built with texts. `BuiltFlow.withTexts` says that; `BuiltFlow.texts` says whether one is left.

`journey_flow_changes.what` is `design`, `time` or `remove`, with `message`, `from_minutes` and `to_minutes` for the last two. `time_journey_flow_message` is the new owner command; `undo_journey_flow_change` takes both kinds back. `readFlowChanges` for one job returns only design changes, so Claude never reads a request about time as one about the words.

The `journeyFlow` checkpoint of a design task follows the tables: `waitHours`, `waitMinutes`, `of` and `removed` are filled in by `private.journey_flow_place`, whoever writes the checkpoint. `get_job` says `sent_note` when the owner chose the time.

`journeyFlowBody` takes `afterMinutes` for an email too; without it its output is unchanged.
