# FLOW-BACK-001: Back on a flow returns to its list

Status: review. Claude Code, 29 Dec 2026. Follow-up to FLOW-FIND-001.

## What it does

- Back on the page of a flow, one in Klaviyo or one GROS built, returns to Live flows with the same days, Live or Draft, and search, when the flow was opened from there.
- From any other tab of Flows, Back opens Journey as before, on the part that was open.

## How

Live flows writes its address in a cookie for `/journey` (`back-to-list.tsx`); the other tabs wipe it (`Tabs`). `BackLink` reads it and accepts only the address of Live flows.

## Owned paths

`features/journey/back-to-list.tsx` and its test, the Back links in `flow-screen.tsx` and `built-screen.tsx`, `Tabs` in `parts.tsx`, `flows-browser.tsx`, `tests/e2e/journey.spec.ts`. No migration, no prompt change, no contract change.

## Limits

- Two browser tabs share the cookie: Back returns to the list that was opened last.
