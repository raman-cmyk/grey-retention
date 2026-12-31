# POP-EDIT-001: Fix and redesign the popup editor

- Status: ready to merge
- Branch: `claude/project-thread-dmmxgm`
- Owner request (30 December 2026): find what is broken on the popup editor page, fix it, and redesign it heavily.
- What he gets: a big preview on the left and one panel on the right with Chat, Words, Offer, Look and Rules (Results first when the popup is live). Click words or the picture in the preview to edit them. Save keeps him in the editor, with undo and redo. "Fix N to go live" opens the exact field. The go-live check is one screen: laptop and phone on the left, the list on the right.
- Fixed: the preview flashed and restarted on every key; the card game was dead after coming back to it; the closed preview stayed dead; answers could not hold commas; a half-written question blocked saving; numbers jumped to 0; the font file was dropped; "Came back" headlines were overwritten; an ended code vanished from the list; "Add an offer" left the editor; Automatic said 5 seconds while the store waits 10 (8 on phones); no save without leaving; two open tabs got stuck; typed text was lost on reload; the go-live check could say "GROS is checking" forever; fix buttons led to the wrong page.
- Structure: `editor.tsx` (frame), `use-popup-draft.ts` and `draft-history.ts` (draft, save, undo), `panel-*.tsx` (tabs), `words.ts` and `question-rows.ts`, `look-*.tsx`, `edit-map.ts` (click to edit), `ready-*.tsx` (go-live check), `editor-link.ts` (`?part=&field=`).
- Removed: `editor-settings`, `editor-fields`, `editor-advanced`, `chat-photo-picker`.
- Changed contracts:
  - `popupRuntime` (hash in `render.ts` recomputed): in previews only, `data-edit`, and the messages `edit` and `question`; `preview_step` takes a `question`. The live popup behaves as before.
  - `StudioDialog` size `studio` is now `editor`.
- Joined with POP-OFFER-TEST-001 (the row under the offers; the check says when going live ends a test) and POP-FROM-001 (`content.look`, first page on the email step).
- Migrations: none. No new AI feature, so no prompt entry.
- Tests: `features/popups/*.test.ts(x)`, `tests/e2e/popups.spec.ts`, `tests/e2e/modal-buttons.spec.ts`, `scripts/test-popup-storefront.mjs`. Screens were looked at at 1470x775 and 1280x620.
- Known limits:
  - Not tried on a real store, with a real Klaviyo account or with the real AI.
  - The small button on the live store uses the system font; the preview uses the brand's font (`loader.ts`).
  - Removing every question leaves a headline that may still speak of questions.
