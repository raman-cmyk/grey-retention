# CAMP-SEQ-CHAT-002: GROS says date problems in the chat

- **Status:** review.
- **Owner request (30 December 2026):** "it should have mentioned in the chat, it showed alert and didnt mention it in the chat", about a drop day that skipped three messages in Launch a sequence. Then: "Either it should have asked to change the date or to remove some of the emails before the drop. It should have asked two things."

## Owned paths

- `features/campaign-workspace/sequence-questions.ts` (`tooSoon`, `sendableFrom`), `sequence-planner.tsx`, the `notice` part of `send-chat.tsx`

## Delivered

- Right after a day that is too soon, GROS names the messages that are too late and asks two things: change the date (to the first day that fits them all, away from closed days) or remove them. A holiday, a birthday and a last shipping day are not moved, so there only removing is offered, or the holiday itself when he chose another day; the date always has Change. Next waits for the choice.
- The alert in the side panel is gone for the owner; the panel says how many messages are removed. Staff, who have no chat there, keep the alert.
- A message for today whose send time has passed (or is less than 15 minutes away) now counts as skipped too. Before, the planner accepted it and the setup refused it later.

## Contracts, migrations

- Optional `notice` on `SendChat`. No migration, no prompt change: the words come from code.

## Known issues

- Typing "remove them" works without AI. A new date in words goes to GROS and was not tried with the live AI. Removing one chosen message by name is not possible in this chat; the setup form after it has a tick for each message.

## Next consumer

- None.
