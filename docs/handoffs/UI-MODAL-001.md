# UI-MODAL-001 — The main button of a window is always in view

- Status: review
- Branch/worktree: `claude/project-thread-ejrht3`
- Owned paths: `app/styles/campaign-modals.css`, `tests/e2e/modal-buttons.spec.ts`
- Owner request (29 Dec): the windows are out of place and he always has to scroll a bit to find the main button.
- Delivered: in every Campaigns window the title, the close button and the main button stay; only the middle scrolls. The steps of "Pick a sequence" share one size, so Next does not move. "Pick a sequence" has its title and search on one line, so a full row of cards fits on a laptop. The same fix for: Add a section, the reference campaign window, the suppression review, the popup photo picker, the popup questions and the email viewers (competitors and admin catalog).
- Second pass (29 Dec, "check other modals too, and check all the pages of the modals"): every window and its steps opened at 1470×775 and 1280×620. Fixed: the popup screens (Pick a popup, the editor, Check before going live, the store line, Live) keep title, Close and next step in view; in the popup editor an open tool or Details no longer sits in a tiny scrolling box (`editor.module.css`, `editor-chat.tsx`); the admin store window keeps its name, Close and Save store in view.
- Third pass (29 Dec, "the chat gets unusable due to super cramped up space" and "the 4 message buttons can go away once the conversation is started"): in the popup editor the four quick buttons and the heading go once a tool is open or a message is sent; closing a tool that was only opened brings them back, and the same tools still open from Details or by asking for them. In the campaign window Who and When share a row, the window uses the full height, and the heading and hint go once the owner has written.
- Also: `components/gros/action.test.tsx` checked a scroll in the same moment the words appeared, and failed once on a busy CI machine. It now waits for the scroll.
- How to use it: give the row of buttons in a Campaigns window the class `campaign-modal-footer`. Outside Campaigns use the shared `components/ui/modal.tsx`, which already works this way.
- Changed contracts: none. Migrations: none.
- Tests: `modal-buttons.spec.ts` walks through the sequence, month, send and steal windows at 1470×775 and 1280×620 and fails when the main button or Close is out of view.
- The same test covers the popup screens and the admin store window.
- Known issues: not opened with real content, only read in code: the offers list and offer email (Competitors), the design pack and admin email viewers, and Home's Review first or auto-send step. Sample data has none to show.
- Next consumer: "Open holiday designs from calendar" also changes the Send an email window.
