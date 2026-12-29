# FLOW-FIND-001: Live or Draft, and a search, on Live flows

Status: review. Claude Code, 29 Dec 2026. Owner request: on the Live flows tab, a switch "Live | Draft" and a search area, so flows are easy to find.

## What it does

- The list on Live flows has a Live | Draft switch in the middle of its head and a search at the right.
- Draft lists every flow in Klaviyo that is not on, and the flows GROS built that are not in Klaviyo yet. A flow GROS built and saved shows once and opens its GROS page. A flow set to manual in Klaviyo is listed here and says so.
- The search looks at the flow's name and its place on the journey, in the list that is open. When only the other list has a match, a button opens it.
- The address keeps the switch and the search (`show`, `find`), so the browser's back button returns to the same list. The date links keep them too.
- No new question to Klaviyo: the flows were already read for the page.

## Owned paths

`features/journey/{flows-browser,live-screen}.tsx`, `live.ts`, `live.test.tsx`, `journey.module.css`, `app/(gros)/journey/live/page.tsx`, `tests/e2e/journey.spec.ts`.

## Contract changes

`LiveFlows` has `drafts`. No migration, no prompt change.

## Limits

- GROS reads the steps of 40 flows at most, live ones first. A draft past that is listed as "Not checked yet"; its page still opens.
- Archived flows are not listed.
