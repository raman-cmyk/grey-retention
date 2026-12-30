# PLAN-APPROVE-001: a plan waits for the owner's approval

Status: ready for review.

Owner, 30 Dec 2026: "I haven't even approved the campaigns. There's not even an approve feature."

## Cause

`campaignCalendar` put the newest plan of every chat on the calendar as soon as GROS wrote it. Each new try at the same month is a new chat, so the plans piled up. They were ideas only: no email, nothing in Klaviyo, nothing that can send.

## What changed

- A plan GROS writes is saved with `proposed: true` and is not on the calendar. Under it: **Approve plan** (owner only).
- Approving saves the plan in the same chat with `approved: { month }` through the existing `save_gros_read_reply`. It counts only when the message was written by that command (`evidence.source = 'workspace_read'`) and by an active owner, so neither an answer of GROS nor a member can approve.
- From a chat of Plan my month (known by its saved context), approving replaces the ideas of older plans for that month. Emails that were made are not touched.
- A change GROS makes to an approved plan waits too; the approved one stays until then.
- Only the newest plan of a month in a chat has the button.
- Campaigns shows the owner "Your plan of 12 campaigns for February waits for your approval" with a button back to it.
- Plans from before this change stay on the calendar. A month with several of them shows the owner "Keep only the newest", with the number of ideas that go; it changes only that month of that store, after his press. (On 30 Dec 2026 he chose this for February.) Nothing is deleted: the chats keep every plan.

Rules: `features/campaign-workspace/plan-approval.ts`. No migration, no new dependency. `answerSchema` got `proposed` and `approved` (both optional). `gros-assistant` prompt version 2026-12-31.1.

Browser test: `tests/e2e/plan-approve.spec.ts` (made-up store and plans).

## Not tried

The live AI, and the owner's real workspace.
