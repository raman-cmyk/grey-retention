# UI-MODAL-001 — The main button of a window is always in view

- Status: review
- Branch/worktree: `claude/project-thread-ejrht3`
- Owned paths: `app/styles/campaign-modals.css`, `tests/e2e/modal-buttons.spec.ts`
- Owner request (29 Dec): the windows are out of place and he always has to scroll a bit to find the main button.
- Delivered: in every Campaigns window the title, the close button and the main button stay; only the middle scrolls. The steps of "Pick a sequence" share one size, so Next does not move. "Pick a sequence" has its title and search on one line, so a full row of cards fits on a laptop. The same fix for: Add a section, the reference campaign window, the suppression review, the popup photo picker, the popup questions and the email viewers (competitors and admin catalog).
- How to use it: give the row of buttons in a Campaigns window the class `campaign-modal-footer`. Outside Campaigns use the shared `components/ui/modal.tsx`, which already works this way.
- Changed contracts: none. Migrations: none.
- Tests: `modal-buttons.spec.ts` walks through the sequence, month, send and steal windows at 1470×775 and 1280×620 and fails when the main button or Close is out of view.
- Known issues: the windows outside Campaigns are not part of that test.
- Next consumer: "Open holiday designs from calendar" also changes the Send an email window.
