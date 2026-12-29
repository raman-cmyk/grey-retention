# FLOW-123 — What each message of a flow did

Date: 2026-12-29

- Status: review
- Branch: `claude/flow-123-message-results`, on top of FLOW-EDIT-001 (raman-cmyk/grey-retention#1142), because that one moves the step list to `flow-steps.tsx`. **Merge after it.**
- Owned paths: `features/journey/flow-results.tsx`, `flowResults` and `totalsOf` in `features/journey/read.ts`, `lib/providers/klaviyo/flow-totals.ts`
- Owner request: "keep building", and "a lot of elements are still missing". The canvas shows numbers on an open live flow; the app had them only on the list.
- Delivered: an open flow that is on shows Sent, Clicked and Sales for 7, 30 or 90 days. Each email and text in the list shows its own: "264 sent · 12% clicked · $2,266". The days chosen on Live flows stay when a flow is opened.
- No new Klaviyo question. The report GROS already asks is per message; GROS only added it up before. It allows 225 a day, so the answer is still kept for an hour. A draft asks nothing.
- The numbers come after the page, so the page opens as fast as before.
- Never a wrong zero: "Nothing sent" only when Klaviyo gave the whole answer. When it counted messages of this flow but none that are in it now, no line shows. When part of the total is of a removed message or another version in a test, the card says so. A message in a test shows its main version only.
- After review: numbers from an older read say how old they are and the page looks again by itself. After Klaviyo says "too often", opening other steps does not ask again until the wait is over; Try again on Live flows does.
- Changed contracts: `readFlowTotals` also gives `messages`; optional, because copies kept in `journey_reads` before this do not have it. Such a copy is read again behind the page, so `shape` did not have to change. `RangeLinks` takes a `path`. `FlowSteps` takes `numbers`. The sample store's messages have their own ids (`M` and the step's id).
- Migrations, prompts, switches: none.
- Tests: `live.test.tsx`, `kept-reads.test.ts`, `tests/e2e/journey.spec.ts` (FLOW-101).
- Known limits: not compared with a real Klaviyo account. Klaviyo may count all versions of a test under one message id; then "Main version" is the wrong word, and only a real test can show it. "Sent" counts messages, not people. The page of a flow GROS built (`/journey/built/…`) does not show numbers yet.
