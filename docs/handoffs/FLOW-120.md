# FLOW-120 — Talk to GROS about every draft that shows

Date: 2026-12-29

- Status: review
- Branch: `claude/project-thread-k9qzz9`, from `main` at `3308152`
- Owned paths: `emailState` in `features/journey/built.ts`, `change-panel.tsx`, `askFlowChange` in `actions.ts`, their tests, `supabase/tests/journey_flow_changes.test.sql`
- Owner request: "Why is talk to gros not working?" on a flow whose first email was visible but still said "Designing", with no chat box.
- What was wrong: when a saved draft fails a check, its job is `qa_failed` and Claude's lease goes on for up to an hour, so that Claude can correct it. Claude had stopped, but the page took a running lease for "Designing" and closed the chat. The database refused a change for the same reason, and "Continue in Claude" could not claim the job either.
- Delivered: a saved draft that failed a check shows as "Needs your look" with the reason, at once. The owner can ask for a change, and a new Claude session can pick it up; the old lease then stops working, as it already did after a reported problem. While Claude really is designing, the owner can ask questions about a draft that shows; a change is refused with the reason, so Claude is not stopped halfway. Without any draft there is still no chat box.
- Changed contracts: `client_design_claim` lets a new session take over a `qa_failed` job. This holds for campaigns too. Taking a request back ends the lease of the Claude that may have read it. Prompt `flow-talk` is version `2026-12-29.2`: GROS knows why a draft failed its check, and offers no change while Claude is designing.
- Migrations: `20261231090000_flow_draft_not_locked.sql` (replaces three functions, no data).
- Tests: `built.test.tsx`, `changes.test.tsx`, `journey_flow_changes.test.sql`.
- Known limits: while Claude corrects a failed check, the page already says "Needs your look". A change asked in that moment stops that correction. The owner still cannot take a flow email that failed its checks as it is: a guard from FLOW-102 blocks that on purpose, because a flow sends by itself.
- Next consumer: which checks can fail a flow email is changed in the design pack work.
