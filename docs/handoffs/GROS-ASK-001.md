# GROS-ASK-001: Send an email understands what he asks for

- Status: review
- Branch/worktree: `claude/project-thread-u0d2yc`
- Owned paths: `features/campaign-workspace/send-brief.ts`, the questions and typed answers in `send-chat.tsx`, the "Send an email chat" part of `features/gros/agent.ts`, the owner's message in `features/letter/writer.ts` and `features/copy-qa/check.ts`
- Owner request (29 Dec): he typed an apology for late Christmas orders. GROS made it a "Holiday message", said the email was set up, and asked which products to show.
- Causes: (1) every email had to be one of six selling topics, with a product and an offer; (2) what he had typed was asked again on cards; (3) setup refused an email without a product; (4) the letter writer may not state a delivery date that is not in the brand facts, so it would have refused "by Friday, January 8" and written a plain note about the shop instead; (5) the chat used the cheap model.
- Delivered:
  - Topic `update`, "A message to customers": no product, offer or design question. It starts as a text email. Choosing a design for it asks for a product, because the design engine needs one.
  - What he said counts as answered and is not asked again. Each answer still has Change, and Check still comes before the build. What GROS takes from a question ("what about the balm?") is only filled in, not answered.
  - When no segment is the group he described, `answers.who` keeps his description and GROS says no segment matches. The audience card itself belongs to the segment task, which prefills from `answers.who`.
  - The letter says only his message. His days, dates and numbers are checked against his words: none added, none lost. If it cannot be written, no email is made; the shop note never replaces it.
  - Delivery dates he stated pass copy QA, also at scheduling (`builtEmail.ownerMessage`), only in a sentence whose days and dates are all his.
  - This chat always uses the deep model (Claude Sonnet when it is configured), so a typed message costs more credits than before.
  - The older one-email chat no longer asks for products and an offer for every email.
- The setup keeps `messageOnly` for this kind of email: only then may a text email go without a product, and a product or offer left over from before is not used. Choosing another kind of email clears the message.
- Changed contracts: `emailTopics` has `update`; `heardEmailSchema` has optional `title` and `who`; `applyHeard` takes `stated`; `fullLog` takes the answers; optional `ownerMessage` on the stored plan slot, `plannedEmail`, `builtEmail` and `checkCopy`; optional `messageOnly` on the setup input, `isMessage`. Migrations: none.
- Prompt library: `gros-assistant` 2026-12-29.2, `letter-writer` 2026-12-29.1, guides updated. An edited version in use in the admin keeps its own base text until it is updated. The letter's message rules are added after the base, so they always apply.
- Tests: `send-brief.test.ts`, `screen.test.tsx`, `setup-prepare.test.ts`, `writer.test.ts`, `letter-steps.test.ts`, `model-route.test.ts`.
- Known issues: checked with made-up AI answers, not the live model. Segments GROS sends to must be engaged ones, so buyers who opened nothing lately do not get the apology. Not changed: Ask GROS refuses a stated delivery date when it puts an email in Klaviyo (`work-worker.ts`), and the popup chat opens a tool by keyword before the AI reads the request (`popupChatTool`).
