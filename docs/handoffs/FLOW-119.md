# FLOW-119 — The page of a built flow, and Talk to GROS

Date: 2026-12-29

- Status: review
- Branch: `claude/project-thread-k9qzz9`, from `main` at `0bc3572`
- Owned paths: `features/journey/built-screen.tsx`, `change-panel.tsx`, `flow-chat.tsx`, `email-frame.tsx`, `talk.ts`, `fresh-on-return.tsx`, `bubbles.ts`, `journey.module.css`, `askFlowChange` in `actions.ts`, and the `flow-talk` entry in `features/admin-console/`
- Owner request: the design of `/journey/built/<id>` is bad, and "What do you want to change?" should have been talking to GROS.
- What was wrong: a form instead of a chat; the email drawn in a box in a box, 538 px wide, so it turned to its phone layout; the internal title above the real subject; the chat box could leave the screen; and "waits 7 days after an order" on every late flow, also one that starts when someone joins a list.
- Delivered: path, open message and chat fill one screen, each scrolling on its own. The path shows start, messages with a small picture of the real email, and stop. The email shows as in an inbox and always in its computer layout (made smaller in a narrow window). The late line uses the flow's own start, and shows once every message is ready.
- Talk to GROS: a question gets an answer and changes nothing. A wish goes to the owner's Claude as before. Times and taking a message out still follow the fixed rules of FLOW-118, without AI.
- AI: new prompt `flow-talk` (`talk.ts`), in the prompt library with its guide. One small call per message that is not about time. No answer (no AI, no credits, more than 15 seconds): a wish goes to Claude as before; a question or a bare "yes" changes nothing and GROS says so.
- Changed contracts: `askFlowChange` can return `reply` (answered, nothing changed) and `note` (said after a change). When the owner says yes to an offer, the saved request is the whole wish as GROS wrote it, not "yes".
- Migrations: none.
- Tests: `changes.test.tsx`, `built.test.tsx`, `prompt-inventory.test.ts`, `tests/e2e/journey.spec.ts`.
- Known limits: answers were not tried with the live AI. Questions and answers stay only while the page is open; changes are kept. A flow that is in Klaviyo still has no chat box. Credits for these calls count as Background work in the credits list.
- Next consumer: editing a live flow by chat can use `FlowChat`.
