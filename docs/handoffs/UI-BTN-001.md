# UI-BTN-001 — A working button shows it inside itself

- Status: review
- Branch/worktree: `claude/project-thread-xn9ogp`
- Owned paths: `app/styles/working-button.css`, `components/ui/use-pressed.ts`, `tests/e2e/working-button.spec.ts`; one small change in each screen with its own working button.
- Owner request (30 Dec): "don't use the word Working in the bottom of the button, it should be an animation in the button itself, fix that everywhere".
- Delivered: while an action runs, a small ring turns inside the pressed button in place of its words. The button keeps its size and color strength. No "Working…", "Saving…", "Building it…" under it or in it, in the owner's app and the admin. Errors and results still show as words.
- How to use it: `ActionButton` and `SubmitButton` do it by themselves. For another button set `aria-busy={busy}`; when several buttons share one busy state, spread `usePressed(busy)('id')` so only the pressed one turns. `data-button` is for something that only looks like a button. `data-own-motion` keeps the old look (the Klaviyo mark in the top bar turns its own icon).
- Changed contracts: `SubmitButton` lost `pendingLabel` (nobody used it). `StealCheck` and `LetterCheck` take an optional `busy`. Migrations: none.
- Kept on purpose: lines inside a chat ("GROS is reading this…"), counts of a long upload ("Uploading 2 of 5"), and "Reading…" lines of a page that loads. They are not under a button.
- The chats' round Send buttons have no ring: the chat itself shows that GROS is answering.
- Reduced motion: the ring stands still.
- Merged with main on 30 Dec: Make this code (#1184) and Move, Undo on the calendar (#1183) show the ring too.
- Tests: `use-pressed.test.tsx`, `action.test.tsx`, `fix-here.test.tsx`, and `working-button.spec.ts` presses Use this template in a real browser.
