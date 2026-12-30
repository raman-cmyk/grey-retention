# GROS-SMART-003: GROS looks back into earlier chats

- **Status:** built on top of GROS-SMART-002 (local, after GROS-SMART-001's pull request), not in a pull request yet
- **Task:** "What did we decide last week?", "you gave me an idea for candles", "what did I say at the start?" GROS was given only the newest 12 messages of the open chat. It now reads the rest.
- **Owned paths:** `features/gros/earlier-chats.ts`

## How it works

- New saved read `earlier_chats`: the newest messages, a search by words, a period in the store's own days, one chat, or the older part of this chat (`this_chat`). No Klaviyo call, no paid question, no migration.
- The reply can show one button to that chat. The app makes its address and words, not the model.
- GROS says the day, and calls something a decision only when the owner said yes or asked for it. Its own unanswered idea is a suggestion.

## Who can read what

- Same rule as the chat list (`private.chat_visible`): his own chats and the shared ones. The worker has no row rules, so the read repeats the rule and always names the workspace.
- Asked in a shared chat, only shared chats are read, his own private ones not, because everyone in that chat reads the reply. A chat that cannot be checked counts as shared.
- The result is never saved with the turn (`neverSaved`), like the calendar.
- When a slow turn continues in another run, that run reads it again before it asks the model. Before, a slow model could ask for it in every run and never answer (review, 30 December; the calendar had this too).

## Contract changes

- `toolNames` has `earlier_chats`. `privateChat`, `today` and `maxChars` of `store-reads.ts` are exported.
- Prompt library: `gros-assistant` 2026-12-29.11, guide updated.

## Checks

- Unit tests run the read against a small table reader, so the filters themselves are tested: teammate's private chat, another store, shared chat, store days, size.
- Tried once on the local database with two members and private and shared chats; the test rows were removed after.

## Limits

- Not tried with the live AI: how well it picks the search words is not measured.
- Search is by exact words or parts of words, in the 100 newest chats and the 120 newest matching messages. It does not know that "soy" and "wax" mean the same candle.
- Files attached to earlier chats are not opened.
- If he shares a private chat later, the replies in it, with what they quoted from other chats, are shared too. That is so for every reply.

## Next

- The open scenarios are in `docs/handoffs/GROS-SMART-001.md`. "Earlier chats" there is done by this task, "a discount code from chat" by GROS-SMART-002.
