# FLOW-124 — Results on the page of a flow GROS built

Date: 2026-12-29

- Status: merged and live (#1160)
- Branch: `claude/flow-124-built-results`
- Owned paths: `features/journey/flow-results.tsx` (shared with FLOW-123), `features/journey/built-results.test.tsx`, `results` in `features/journey/built-screen.tsx`
- Owner request: "Results on GROS flows", after FLOW-123 put the numbers on the store's own flows.
- Delivered: a flow GROS built that is on (or manual) in Klaviyo shows Sent, Clicked and Sales for 7, 30 or 90 days, and what each email and text did in place of "Ready". The days and the open message stay in the address.
- A flow that is off, archived, gone or that GROS cannot check shows no numbers; the page only makes the short status read it made before.
- Which number belongs to which message: GROS does not keep Klaviyo's message ids. It reads the flow and compares it with what it saved: no split, the same number of messages, the same kinds in the same order, and the names GROS gave them ("Email 1", "Text 1"). One difference and no message gets a number; the total stays, with "This flow was changed in Klaviyo" and a link to the page that shows each message as it is now.
- Changed contracts: `ResultsCard` takes the page's `path` and a flow that may still be on its way. `builtHref` takes the range. `klaviyoFlow` in `read.ts` gives a flow or null and never throws.
- Migrations, prompts, switches: none. No new kind of question to Klaviyo: the report is the one FLOW-123 shares.
- Tests: `built-results.test.tsx` makes the flow with the real save request (`journeyFlowBody`), reads it back and renders the page as the server does.
- Known limits: not tried on a real Klaviyo account, and a sample store cannot save a flow, so no browser test covers it; the page was looked at once with a made-up match. An owner who renames a message in Klaviyo sees the total only. If Klaviyo gives our names back differently, every flow shows the total only: check this first on a real account. In a very rare case a save that lost its answer can later take over an older draft of the same flow (`save.ts`), whose messages may have other words under the same names.
