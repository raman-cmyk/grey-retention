# GROS-SMART-005: Ask GROS knows what is inside one flow

- **Status:** built on top of GROS-SMART-004 (local, after GROS-SMART-001's pull request), not in a pull request yet
- **Task:** "why does my welcome flow not sell?", "which email in it is weak?", "what does my cart email say?", "who gets this flow?". Ask GROS had only one total per flow and Klaviyo's raw definition, without numbers per message or any email words.
- **Owned paths:** `features/gros/one-flow.ts`

## How it works

- The same tool name, `flow_detail`, now gives a clean answer: what starts the flow, who is left out, its splits, and each message in order with its time, on or off, subject, sent, clicked, sales and sales per message sent.
- GROS can name the flow by the owner's words. When old drafts have the same name, the one that is on is taken. When no name fits, it gets the list with what starts each flow.
- `words: true` reads what the first six emails say; `email` reads one in full. When an email has little text and pictures, the answer says that words inside pictures cannot be read.
- The rules and the kept numbers are those of the Flows pages (`features/journey`), so the chat and the page do not disagree. Numbers of today are not asked again: Klaviyo allows 225 of these questions a day.
- The flow itself is read fresh. When Klaviyo does not answer, a copy of at most 7 days is used and its time is given.
- The whole read ends within about 32 seconds, because the worker starts a tool only with 40 seconds left.
- `flow_results` now also gives each flow's id and page.
- Steps GROS cannot read (some tests, webhooks, list changes) are named with their number, so it does not call an incomplete flow complete.
- A result that is too long loses words first, then paths, then messages, and says how many.

## Who can read what

- Flows and their numbers are visible to every member on the Flows pages, so nothing private is added. Every read names the workspace, and a kept copy is only used for the same Klaviyo connection.
- Read only. No customer is in the result.

## Contract changes

- `features/journey/read.ts` exports `ordersOf`, `totalsName`, `flowOf`, `storeOf` and `JourneyParts`, split out of the page's own read without changing it.
- `resultsData` takes the number of days.
- When Klaviyo does not answer and no copy is kept, the answer is "unknown now": the older way would wait for the same Klaviyo again.
- Without a live Klaviyo key here (for example only the Klaviyo sign-in for tools), the older way still answers.
- Prompt library: `gros-assistant` 2026-12-30.2, guide updated. No migration.

## Checks

- Tried on the local database with the service key: the kept copies are found for the right workspace and connection, and another workspace gets nothing. The rows were put back after.
- `journey.spec.ts`, `live-flow-edit.spec.ts` and `gros.spec.ts` pass. `gros.spec.ts` UC-18 needs a clean local database: it finds its own rows of earlier runs.

## Limits

- Not tried with the live AI or a real Klaviyo account; tested with the recorded sample flows.
- No opens and no number of orders per message.
- Words inside pictures are not read.
- GROS does not change a flow from this chat. It sends the owner to the flow's page, where Edit has its own chat (GROS-SMART-004).
- Flows GROS built that are not saved in Klaviyo yet are not in this read.

## Next

- The open scenarios are in `docs/handoffs/GROS-SMART-001.md`. "What a flow's emails say and earn" there is done by this task.
