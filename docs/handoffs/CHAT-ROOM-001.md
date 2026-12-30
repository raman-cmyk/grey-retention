# CHAT-ROOM-001: more room in every GROS chat

- **Status:** in progress
- **Asked by the owner:** 30 December 2026. "Have enough space for the chats", a small text bar like ChatGPT's, and when something big opens in a chat it goes on the left while the chat becomes a phone-width column on the right.

## Part 1: the shared pieces

- `components/ui/chat-bar.tsx` (`ChatBar`): one line high (52px), grows to 160px, then scrolls. No text of its own. Slots: `start` (round buttons, look `chatBarButton`) and `above` (files, chips).
- `components/ui/chat-split.tsx` (`ChatSplit`): `chat`, `panel`, `panelLabel`. Panel left, chat 390px right; without a panel the chat is centred at 760px. Fills its parent, stays mounted, stacks under 900px of its own width.
- `features/gros/composer.tsx` sits on `ChatBar`. The id `gros-message` and all accessible names are the same.
- No migration, no AI prompt, no change of a server contract.

## Who owns what

- Plan my month and `features/gros/conversation.tsx`: the Plan my month redesign.
- `features/autopilot/`: the Autopilot chat.
- Every other chat: this task, part 2.
