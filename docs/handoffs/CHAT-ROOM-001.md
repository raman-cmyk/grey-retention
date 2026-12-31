# CHAT-ROOM-001: more room in every GROS chat

- **Status:** in progress
- **Asked by the owner:** 30 December 2026. "Have enough space for the chats", a small text bar like ChatGPT's, and when something big opens in a chat it goes on the left while the chat becomes a phone-width column on the right.

## Part 1: the shared pieces

- `components/ui/chat-bar.tsx` (`ChatBar`): one line high (52px), grows to 160px, then scrolls. No text of its own. Slots: `start` (round buttons, look `chatBarButton`) and `above` (files, chips).
- `components/ui/chat-split.tsx` (`ChatSplit`): `chat`, `panel`, `panelLabel`. Panel left, chat 390px right; without a panel the chat is centred at 760px. Fills its parent, stays mounted, stacks under 900px of its own width.
- `features/gros/composer.tsx` sits on `ChatBar`. The id `gros-message` and all accessible names are the same.
- No migration, no AI prompt, no change of a server contract.

## Part 2: every chat outside Plan my month and Autopilot

- **Send an email** (`send-chat.tsx`, `screen.tsx`): the designs and then the finished email sit on the left in a `ChatSplit`, the chat on the right. While an earlier answer is being changed the left side stays, but takes no clicks. Start over is a round button inside the text bar.
- **Launch a sequence** (`sequence-planner.tsx`): on Info and in Change the plan the message list is on the left and follows every answer. Before the main day is known it counts in days from it.
- **Flow chats** (`features/journey/flow-chat.tsx`): `ChatBar`, chat 390px wide from a 1400px window.
- **Approve step** (`features/email-replica/`): window up to 1320px, both emails share the room, the chat column is 390px and has no gray box around it.
- `ChatBar` styles name the bar, so field styles of a window around it do not leak in.
- Not here: the popup editor and the popup chat (the popup thread uses the same pieces), Ask GROS (after the Plan my month redesign has merged its `conversation.tsx`).
- Checked: `campaigns`, `journey`, `live-flow-edit` and `modal-buttons` in the browser on sample data, looked at in 1470 x 775 and the Approve step in 1280 x 620. Not tried with the live AI or a real store.

## Who owns what

- Plan my month and `features/gros/conversation.tsx`: the Plan my month redesign.
- `features/autopilot/`: the Autopilot chat.
- Every other chat: this task, part 2.
