# FLOW-126 — The page of a built flow says how it gets into Klaviyo

Date: 2026-12-30

- Status: review
- Branch: `claude/project-thread-b77ywk`
- Owner request, 30 December 2026, on a Win back flow with 0 of 2 emails ready: "how do we push this to Klaviyo, once done".
- Cause: "Save in Klaviyo as a draft" shows only when every email is ready and `JOURNEY_SAVE=on`. Before that, or with the switch off, nothing on the page spoke of Klaviyo.
- Owned paths: `nextWords` in `features/journey/built-screen.tsx`; `flows` in `features/operations/live-switches.ts`.
- What changed: one line under the flow's name, for the owner only and only while no button says the same: emails not ready; saving not switched on; saved as a draft while Turn on is not offered. Admin → Operations, Dashboard and Klaviyo show two more switches: "Flows into Klaviyo" (`JOURNEY_SAVE`) and "Turning flows on" (`JOURNEY_TURN_ON`), marked when the Klaviyo write lock still stops them.
- No switch was changed and nothing was written to Klaviyo. Saving a flow is still not tried on a real account (`docs/FLOW_KLAVIYO_TEST_PLAN.md`).
- Migrations, prompts, dependencies, contract changes: none.
- Tests: `built.test.tsx`, `live-switches.test.ts`.
