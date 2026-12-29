# CAMP-SEQ-CHAT-001: a real GROS chat in Launch a sequence

- **Status:** review. Built on GROS-ASK-001 (PR 1131), which merges first.
- **Owner request (29 December 2026):** "A gros chat was supposed to be here asking these questions, right question at right time", about the Info step.

## Owned paths

- `features/campaign-workspace/sequence-questions.ts` (new), `product-tile.tsx` (new), `sequence-planner.tsx`
- The `sequence` parts of `send-brief.ts` and `send-chat.tsx`. `sequence-products.tsx` from CAMP-SEQ-PRODUCT-001 is gone: the product card is in the chat now.

## Delivered

- Info is the same chat as Send an email. GROS asks one thing at a time; each choice is a card, and he can type instead. What he says is not asked again, and every answer has Change. Next waits for the last answer.
- The questions follow the sequence: a code only for sales, holidays and a few others; "What is the deal?" for a sale without a code; what only he can know (the gift, the prize, who it is made with) is required. A plan of texts only asks for no product. Coming from a segment, GROS does not ask who gets it.
- Holidays bring their own day (US dates), to confirm.
- The panel on the right fills in as answers come. The setup form gets products, code, audience, day, time and words.
- Another sequence starts its questions again; only who gets it stays answered, and the products stay ticked.
- Products show as photo tiles in Send an email too, with products pushed first on Brand in front.

## Contracts, migrations

- `SendAnswers.sequence`, `offersFor`, a third argument on `typedMessage`; optional `done` and `onStore` on `SendChat`, whose design and check props are optional. `SequenceSetupChoices` has `offerCode` and `audience`. No migration.
- Prompt: `gros-assistant` 2026-12-29.3, guide updated.

## Known issues

- Checked with made-up AI answers and sample products, not the live model or a real store. Typed messages use the stronger model and cost credits; the cards cost nothing.
- Staff cannot read the store here, so they keep the short form and go on in the GROS chat.
- A typed message that fails to send after he left the step is lost.

## Next consumer

- None.
