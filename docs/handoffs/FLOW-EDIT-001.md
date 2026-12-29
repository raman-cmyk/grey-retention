# FLOW-EDIT-001 — Edit a live flow by chat, and push it

Date: 2026-12-29

- Status: review
- Branch: `claude/project-thread-qrbz73`, from `main` at `8becfe8`
- Owned paths: `features/journey/live-edit/`, `features/journey/flow-steps.tsx` (taken out of `flow-screen.tsx`), `app/(gros)/journey/[flowId]/edit/`, `lib/providers/klaviyo/flow-step.ts`, two client methods in `lib/providers/klaviyo/client.ts`
- Owner request: edit an opened live flow with a chat on the right, and the whole way from Edit to live. His "build it asap" also approves changing his own flows, only on his Push.
- Delivered: Edit on a flow (owner only); steps, open message and Talk to GROS on one screen; a click on a part of the email makes the chat about that part; Live now and New; Undo; a check screen with old next to new, Leave out, and who gets what; Push to live; the result; Put the old version back.
- What can change: subject, preview text, words of an email or text, link, colour, taking a text, picture or button out, a message on or off, the length of a wait. What cannot: new steps, who enters, filters, new pictures or blocks, fonts.
- How a push stays safe: see items 11 and 12 of `docs/KLAVIYO_WRITE_LOCK.md`. Everything is read and prepared first. What each step was is saved before Klaviyo is asked. A step counts as done only when Klaviyo shows it. A push that was cut off can be put back too. Putting back never goes over an edit made in Klaviyo since.
- AI: new prompt `live-flow-edit`, in the prompt library with its guide. One call a chat message. The AI names a piece and what it becomes; it never writes HTML, and code checks every change.
- Migration: `20261231200000_live_flow_edits.sql` (`live_flow_drafts`, `live_flow_pushes`, `save_live_flow_draft`, `begin_live_flow_push`, `record_live_flow_push`), test `live_flow_edits.test.sql`.
- Changed contracts: `FlowChat` takes `ask` and `part`; `EmailFrame` takes `onPick`, which lets the page look into the frame (scripts stay off); `KlaviyoClient` has optional `changeFlowStep` and `endFlowTest`.
- Switches: none new. Push needs `KLAVIYO_WRITE_LOCK=unlocked`, like every write.
- Tests: `features/journey/live-edit/*.test.ts(x)`, `tests/e2e/live-flow-edit.spec.ts`, pgTAP.
- Known limits: not tried on a real Klaviyo account nor with the live AI. Klaviyo's docs do not say whether it copies a template into the flow; both ways are handled. A changed drag and drop email becomes an HTML email in Klaviyo. A test that ended cannot be started again. "Send me a test email" from the design is not built. Emails over 300,000 characters keep their design.
