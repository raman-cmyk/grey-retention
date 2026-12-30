# GROS-ASK-006: Send an email always opens a new chat

Status: ready for review. Follows GROS-ASK-001 to -005. No migration.

## What the owner saw (30 Dec 2026)

He closed "Send an email" and opened it again: the old chat came back. In the
same picture GROS asked "Which do you want?" and right below it the app asked
"What do you want to send?".

## Why

- The window kept the chat on purpose until the email was built, so that a
  close by accident lost nothing. "Start over" was the only way out.
- GROS had not filled in what the email is about, because the 25% was over the
  maximum. So the app still asked its first question under GROS's own.

## What changed

- Closing the window ends the chat. Every way in starts a new one: New, a day on
  the calendar, a link. Only an email that is being set up right now stays until
  that is done, and nothing of it can land in the next chat (`changeThis`).
  When that fails while the window is closed, his email comes back once, with the
  same request, so a retry never makes a second campaign.
- A click next to the window no longer closes a chat he is in. Close and Escape do.
- While GROS finds out what he wants, only GROS's words ask (`inTalk`).
- His first words are the message, also when they end in a question. A
  discount or product inside a question still needs his yes.
- Prompt `gros-assistant` 2026-12-30.7: fill in the email as soon as it is clear,
  also when one part can't be done, and put the decision in `ask`.

## Limits

- A closed chat about an email cannot be opened again in this window.
- Not tried with the live AI. GROS's answers in tests and pictures are made up.
- GROS cannot make a discount code in the store.

## Owned paths

`features/campaign-workspace/` (screen, send-chat, send-brief),
`features/gros/agent.ts`, `tests/e2e/modal-buttons.spec.ts`.
