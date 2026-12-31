# POP-FROM-001 — Make a popup from a link or picture

- Status: ready to merge
- Branch: `claude/project-thread-x0etoc`
- Owner request (30 December 2026): "13. Make a popup from a link or picture. build that shit too".
- What he gets: on Popups, "From a link or picture" (and the "Seen one you like?" tile at the end of "Pick a popup you like") opens a window. He adds, drops or pastes a picture of a popup, or pastes a link, and clicks "Make it mine". GROS makes his own draft of the same kind and opens it in the editor.
- How: a vision agent (`popup-from-picture`) says how the popup is arranged (first page, nearest library style, photo place, alignment, shapes, tone) and writes new words. It answers only with choices from fixed lists. Code (`from-apply.ts`) picks the style and builds the popup with the brand's own logo, colours, fonts, photos and offer. No markup, picture, colour, price or link of the other brand is used.
- Safety: owner or admin only, checked before anything is opened. A link is opened with the guarded fetcher (https, port 443, no private address, three redirects, size and time limits); a page is only read for the pictures it names for sharing and none of its code runs. Pictures are decoded and drawn again as JPEG. Words that name a percent, money, a gift, a deadline or a link are dropped and the style's own words stay. Consent and privacy words are never touched.
- Owned paths: `features/popups/from*`, `features/popups/look.ts`, `features/popups/shrink-picture.ts`, `app/(gros)/popups/new/from/`.
- Changed contracts: `PopupContent.look` (optional). `popupSteps` has no `hook` page when `look.opensOnEmail` is on; that first page shows `signupHeading` and `signupBody`, with the offer added by the layout. Popups without a look render as before.
- Migrations: none.
- Prompt library: "Popup from a picture" in `agents.ts` and `prompt-guides.ts`.
- Tests: `from-picture.test.ts`, `from-action.test.ts`, `from-screen.test.tsx`, one journey in `tests/e2e/popups.spec.ts`. Six arrangements were looked at in Chrome at 1280×720 and 390×760.
- Known limits:
  - Not tried with the real AI: no paid AI was used here. Without an AI that sees pictures the window says so.
  - A popup on a live store is added by the store's scripts, so a store link usually shows none. The window then asks for a screenshot.
  - It is the same kind of popup in his brand, not a pixel copy.
