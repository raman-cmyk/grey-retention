# GROS-ASK-003: Send an email talks like a colleague and writes the text email itself

- Status: review
- Branch/worktree: `claude/project-thread-u0d2yc`
- Owned paths: `features/campaign-workspace/{letter-check,letter-preview,setup-plan}.ts(x)`, the order of questions and typed answers in `send-brief.ts` and `send-chat.tsx`, the "Send an email chat" part of `features/gros/agent.ts`, `ownerLetter` in the build
- Owner request (29 Dec): GROS sorted his apology into a kind it could accept. It should say what it understood, make the segment (SEG-DESCRIBE-002), ask about a discount on the next order, decide text or designed itself, and skip Pick a design and show the text. Klaviyo Composer is the example: it matches or drafts the audience, shows the content at once, is changed by talking, and never sends without review (public help pages; nothing was opened or made in Klaviyo).
- Delivered:
  - GROS decides text or designed (`format`) and says why. "Make it a designed email" changes it.
  - One question about a discount when one is fair (`offer_question`). The owner picks a real code or No discount. A code is never picked for him.
  - What he said himself is a short list with Change, not questions he was never asked. The date is not asked for a message: it is shown with the email.
  - A text email is written automatically and shown in the chat. He changes it by telling GROS (`rewrite`). Nothing is saved before "Create this email", and the build then uses exactly that letter.
  - Changing the message, product, discount or kind writes it again. Who and when do not.
- How the approved letter is kept honest: only its words come from the browser. Links, code, percent and signature are read again at build (`approvedLetter`), and all checks run again. If it fails, or the discount is not the one he saw, no email is made (`copy_failed`); another text never replaces it.
- Changed contracts: `heardEmailSchema` has optional `format`, `offer_question`, `rewrite`; `setupInputSchema` has optional `letter`; the stored plan slot and `plannedEmail` have optional `ownerLetter`; setup operation `letter` (owner only, saves no setup); `peekAngles` reads the next angle without using it. A message may now carry an offer. Migrations: none.
- Cost: each writing uses the workspace's credits, one call per version (more when a check sends it back). `EMAIL_BUILD_AGENTS` must be on and an AI key set; without them the screen says GROS could not write it.
- Prompt library: `gros-assistant` 2026-12-29.6, `letter-writer` 2026-12-29.2, guides updated.
- Tests: `letter-check.test.tsx`, `letter-preview.test.ts`, `send-brief.test.ts`, `screen.test.tsx`, `setup-service.test.ts`, browser journey in `tests/e2e/modal-buttons.spec.ts`.
- Known issues: checked with made-up AI answers, not the live model or a real Klaviyo account. The angle of a text email that sells is looked up when it is shown and picked at build; if another email took that angle in between, the two can differ.
