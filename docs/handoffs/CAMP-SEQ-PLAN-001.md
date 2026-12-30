# CAMP-SEQ-PLAN-001: change the plan, own code, holiday dates, niche designs

- **Status:** review.
- **Owner requests (30 December 2026), Launch a sequence:**
  - "Can you please not just use followed brand in here, we can use any niche brands + followed brands, also change the build from your brand to Will be designed from your chosen design pack or something short"
  - "This page needs a fix any thing from the final plan button, which leads them to open a gros chat and they can maybe remove the last chance email"
  - "I should be able to add code too, also I just created a new years campaign, shouldn't it have known the date by itself"

## Owned paths

- `features/campaign-workspace/`: `sequence-planner.tsx`, `sequence-questions.ts`, `sequence-designs.ts`, `sequence-design-grid.tsx`, `add-code.tsx`, `pickDesigns` in `design-model.ts`; small parts of `send-chat.tsx`, `send-brief.ts` (context), `contracts.ts`, `screen.tsx`, `setup-panel.tsx`

## Delivered

- A sequence for a holiday fills in its day by itself, from the holiday list of the store's country. GROS does not ask; Change stays. When that day is too soon for some messages, GROS says so first (CAMP-SEQ-CHAT-002).
- "Add a code" at the code question, also in Send an email: code, percent, optional last day. Saved with the same command as in Settings, then chosen. More than the biggest discount is refused before saving, with the reason.
- Designs come from followed brands, brands in the same niche and the email library, both for GROS's own picks and in "I'll pick", which has a search. When none fits the sequence, GROS takes an email of the chosen design pack: "From your design pack". A store without a pack of real emails reads "In your brand style".
- "Change the plan" at Designs and on the last screen opens the chat: remove a message or put it back, change the date, products, code or who gets it, with a press or in his own words.

## Contracts, migrations

- `heardEmailSchema.messages` (optional: titles to remove or put back). The app matches the titles, does it and says so; the model never claims it. `gros-assistant` 2026-12-30.8; prompt guide updated.
- `SendChat`: optional `choices`, `onMessages`. `SequencePlanner.onSetup` also gives the chosen designs. No migration.

## Known issues

- Not tried with live AI, a real store or a real design pack. "Remove the last chance email" works without AI when the title is exact; other words go to GROS.
- Pack emails whose niche the library does not know can not be used: the campaign setup refuses them (`submit_campaign_setup`).
- GROS does not make the code in Shopify; it must already work there. A new message, another channel or an own day for one message is not possible here.

## Next consumer

- None.
