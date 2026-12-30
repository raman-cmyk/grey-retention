# POP-WALK-001 — See the steps of any popup

- Status: review
- Branch: `claude/popup-step-through`
- Owned paths: `features/popups/{walk-steps,steps,bare-document,library-preview}.*`, and the button's place in `pick`, `new-popup`, `gallery`, `ready-screen` and `editor`
- Owner request (30 Dec): "whenever they open a popup i also want there to be a button where they can visually go through the steps of the popup".
- Delivered: one "See the steps" button wherever a popup is shown: each style (Popups page and Pick a popup), the picture of each of "Your popups", the editor, and Check before going live. It opens the popup large with Back, Next, every page by its name, Desktop and Mobile, and "Play it". Left and right arrows work; Escape closes, also from inside the popup.
- The popup in it is the real preview, so the owner can also play it. A sign-up there is simulated: nothing is sent. Opening it makes and saves nothing.
- Going back to the game loads it fresh. The pages are read from the popup's own document (`documentSteps`), checked against `popupSteps` for the whole library.
- Changed: the editor's small "Play it" moved into this window. `libraryPicture` returns a style's code beside its document; `libraryPreview` still returns the document alone.
- Not in it: the small teaser button on the store. The editor's Button tab shows that.
- Migrations: none. Dependencies: none. Runtime: unchanged.
- Tests: `walk-steps.test.tsx`, the walk in `popups.spec.ts`, and cases in `library`, `editor` and `gallery`. Walked in Chrome at 1440×900 and 390×760 with a throwaway page.
