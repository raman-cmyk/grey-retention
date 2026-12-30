# GROS-SMART-002: save a discount code from the chat

- **Status:** built on top of GROS-SMART-001 (its pull request is still open), not in a pull request yet
- **Task:** the owner writes "I made code SPRING15, 15% off until 10 January" in Ask GROS. One button under the reply saves it, so he does not type it again in Settings.
- **Owned paths:** `features/gros/code-offer.ts`, `features/gros/save-code.tsx`, `tests/e2e/gros-code.spec.ts`

## How it works

- The model fills `code: {code, percent, expires}` when it heard a code and its percent (`features/gros/agent.ts`).
- `codeOffer` (code, not AI) shows the button only when the owner wrote that code and that percent himself in this conversation, the percent is a whole number from 1 to 100 and the last day has not passed. His own spelling is kept. The button says all that is saved: "Save SPRING15: 15% off, until 10 Jan 2027".
- Nothing is saved before his click. The click runs `addDiscountCode`, the same command as Settings, Campaign rules: his own login, his role, the date, no double codes, and the Shopify check when the store is connected.
- Only the workspace owner sees the button, as with the other buttons under a reply.
- Page guide: codes are in Settings, Campaign rules; Brand, Offers is his limit and what shoppers get.

## Contract changes

- `decisionSchema.code`, `answerSchema.code` (a field of its own, so an open page with older code still reads the answer). No migration, no new dependency.
- Prompt library: `gros-assistant` 2026-12-29.10, guide updated.

## Checks

- Browser test with a real click on the local database: offered is not saved, one click saves it once, a second click does not save it twice, and it shows in Campaign rules. The answer in that test is written by the test.

## After review (30 December)

- A number counts as a percent only with % or the word (15%, 15 percent, 15 Prozent), and only in the same message as the code or the one next to it. Before, "$15 off" or "until 15 January" could give a button for 15% off.
- Only what the person who asks typed in this chat counts: not a teammate's message, not a follow-up GROS suggested.
- His spelling comes from the message where he named the code, not from a word like it later ("the summer email").
- Code, not only the prompt, keeps the button out of "Send an email" and "Launch a sequence".
- The reply no longer promises a button, because the model cannot see if the checks passed.

## Limits

- Not tried with the live AI: how well it hears a code in real messages is not measured.
- Only percent codes, as everywhere in the app.
- An end date he did not name cannot be caught by code; the button shows the date, so he sees it before he clicks.
- Not offered inside "Send an email" and "Launch a sequence": those screens ask for the code from their own list, which does not refresh after a save.

## Next

- The open scenarios are listed in `docs/handoffs/GROS-SMART-001.md`; "a discount code from chat" there is done by this task.
