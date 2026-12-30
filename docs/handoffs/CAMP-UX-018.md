# CAMP-UX-018 — Send an email opens at full height

- Status: review
- Branch/worktree: `claude/project-thread-3qtnle`
- Owned paths: the `.campaign-send-dialog` size in `app/styles/campaign-modals.css`, its check in `tests/e2e/modal-buttons.spec.ts`
- Owner request (30 Dec): the Send an email window is too short when it opens.
- Cause: the window took the height of its content until the first message was sent, and only then became tall.
- Delivered: it has its full height (up to 860px, always 24px from the top and bottom of the screen) from the start, so it no longer jumps after the first message. The question is at the top and the box to write in at the bottom.
- Launch a sequence uses the same chat, but its window already has a fixed height. Not changed.
- Changed contracts: none. Migrations: none.
- Tests: `modal-buttons.spec.ts` now expects the full height for the empty chat.
- Next consumer: none planned.
