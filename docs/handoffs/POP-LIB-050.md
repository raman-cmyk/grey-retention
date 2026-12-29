# POP-LIB-050 — Half of the 100 popup concepts, in the library

- Status: merging (the owner asked for them in the Popups page)
- Branch: `claude/popup-library-50`
- Owner request: "incorporate like half of the popup that we made from the 100 … the ones that make sense".
- What he gets: 44 new styles (25 games, 14 quizzes, 5 offers) beside Pick a card, Quick quiz and Welcome offer, all in his layout. "Best for you" shows 12; the other tabs hold the rest.
- How they were chosen: public results first (spin, scratch, slot, gift, plinko), then one-tap games and quizzes whose answer a flow can use. Left out: invented counts, timers that end nothing, skill games that claim a bigger prize, and anything that needs points, referrals, a prize draw or a waitlist. Public studies disagree on whether games win more sign-ups, so nothing here promises it.
- Changed contracts: a split template's schema may carry `play` (`scratch`, `hold`), `playMs`, `look`, `mystery` and `questions` (`SplitStyleOptions`). A split game may be one thing to play. Every game gives the store's one offer, whatever is picked.
- Runtime: scratching (a canvas), press and hold, and a wait for the game's own movement; new `runtimeHash`. The button and the keyboard play every game.
- Popups page: one read for all versions, pictures only for the four styles shown, and the popup script is sent once (`slimDocument`). New popups are named after their style.
- Migration: `20261231130000_popup_library.sql` (data only). Its styles need this code to play, so both go out together.
- Tests: `library.test.ts` (each style compiles, equals its seed and can be played to the end), `library-preview.test.ts`. Every page was walked in Chrome at 1280×720 and 390×760 with four brands, one with a long free-shipping offer.
- Known issues: not tried on a real store or a real phone.
