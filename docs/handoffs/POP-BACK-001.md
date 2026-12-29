# POP-BACK-001 — The Popups page stays behind a popup window

- Status: review
- Branch/worktree: `claude/project-thread-0rf1o5`
- Owned paths: `app/(gros)/popups/**`, `features/popups/{behind-window,popups-list,not-read,window-loading,studio-page}.tsx`, `features/popups/form-stats.ts`
- Owner request (29 Dec): "When I did See all it did open a modal but the background is grey, why?"
- Cause: Pick a popup, the editor, Check before going live and What GROS tested are pages with their own address. Each one drew only the window on a flat grey colour, so no page was behind it.
- Delivered: `app/(gros)/popups/layout.tsx` now draws the Popups page. Next keeps a layout between its pages, so the page stays where it was, dimmed and out of reach (`inert`), while a window is open. Close, Back and the browser's back button show it again at the same scroll place. Opening a window by its address, or reloading, shows the page behind too. While a window loads, the page dims at once.
- `page.tsx` is empty on purpose: the page is `features/popups/popups-list.tsx`.
- Klaviyo: the page is now also drawn behind a window and after each save there, so the form numbers are kept for one minute per store (`keptFormStats`). An empty answer or a failure is never kept.
- Changed contracts: none. Migrations: none. Dependencies: none.
- Tests: `behind-window.test.tsx`, `form-stats.test.ts`, and "a popup window opens over the Popups page" in `modal-buttons.spec.ts`.
- Known issues: `popups.spec.ts` needs `connections.spec.ts` to run before it (it connects the sample Klaviyo), as in the full run. It was already so.
- Next consumer: PR 1145 changes one line of the old `app/(gros)/popups/page.tsx` (`popupsPageStyles`); that line now lives in `features/popups/popups-list.tsx`.
