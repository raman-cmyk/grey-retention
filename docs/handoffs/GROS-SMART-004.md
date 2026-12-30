# GROS-SMART-004: the chat of a running flow knows its numbers

- **Status:** built on top of GROS-SMART-003 (local, after GROS-SMART-001's pull request), not in a pull request yet
- **Task:** on the edit page of a flow that is in Klaviyo, an owner asks "how is this doing?", "which email is the weakest?", "turn off the worst one" or "who gets this?". GROS had none of those facts there, while the flow's page shows them.
- **Owned paths:** `features/journey/did.ts`, `features/journey/live-edit/facts.ts`

## How it works

- `askLiveFlow` gives the AI the last 30 days: sent, clicked and sales, for the flow and for each message by its step, with sales per message sent worked out by the app.
- Also: what starts the flow, its filters, a message's own filter and the question of each split, in the same words as the flow's page.
- `did.ts` holds the rules for one message's numbers. The page and the chat both use it, so they never say another number. Unknown stays unknown, never zero.
- Under 100 sent the app marks a message as too few to judge.
- The numbers come from the read the flow page already makes, kept for an hour. The chat waits at most 5 seconds for them. A flow that is off asks Klaviyo nothing, as on its page.

## Contract changes

- `startWords` moved from `flow-screen.tsx` to `map.ts`; `countsMore` from `flow-results.tsx` to `did.ts`. No change on screen.
- Prompt library: `live-flow-edit` 2026-12-30.1, guide updated.
- No migration, no new route.

## Limits

- Not tried with the live AI or a real Klaviyo account.
- Always 30 days in the chat. The flow's page also shows 7 and 90.
- No opens and no number of orders: Klaviyo is not asked for them here.
- A flow GROS built that is not saved yet has no numbers, so its chat (`flow-talk`) is unchanged.
- The numbers mix what was sent before and after a change made in the period. GROS does not know when a message was last changed.

## Next

- Ask GROS still has numbers per flow only (90 days), not per message.
- The other open scenarios are in `docs/handoffs/GROS-SMART-001.md`.
