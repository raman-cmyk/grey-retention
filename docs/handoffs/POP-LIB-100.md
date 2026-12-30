# POP-LIB-100: The rest of the 100 popup ideas, and pictures in the admin

- Status: review
- Branch: `claude/project-thread-etj3pt`
- Owner request (30 December 2026): "Most of the 100 popup ideas. The code has 2 built-in styles. I can't see styles you uploaded in the admin. fix this"
- Owned paths: `features/popups/samples/library-more.ts`, `library-icons.ts`, `library.ts` (exports only), `compile.ts`, `runtime.ts`, `split.ts`, `render.ts` (root attributes and `runtimeHash`), `data.ts` (library reads), `admin-list.tsx`, `admin-pictures.ts`, `app/(admin)/admin/popups/page.tsx`, one migration.

## What he gets

- 35 new styles beside the 44 of POP-LIB-050 and the first five: 29 games, 4 quizzes, 2 offers. 84 in all, published, so every store finds them under Games, Questions and Simple. "Best for you" stays a short list of 12.
- Admin > Popups shows a picture of every style, by kind, and each opens its editor. Only a style stores cannot see (draft, archived) carries its state.

## The 21 ideas that are not styles, and why

- Possible already: free gift, free sample, free shipping (any style says it when that is the store's offer); teaser tab (a setting of every popup).
- Needs two or more offers in one popup: email and text bonus, choose your discount, pick your reward.
- Needs something GROS does not have: punch card, points, daily streak, giveaway draw, refer a friend.
- Would say something nobody checked: donation, "others joined" count, countdown, guess the price, myth or fact, trivia, learn and earn.
- Email or text: the sign-up always needs an email first. Pick 3 favorites: answers have no product photos yet.

## Contract changes

- Split schema: `play` also takes `tap` (with `taps`, 2 to 20) and `order` (with `order`, every card once); `look` also takes `rank` (what was picked is gone from the next question) and `full` (covers the page).
- A question may have 12 answers instead of 6 (birth months). `edit-agent.ts` says so (new prompt version).
- `readGallery` reads up to 300 styles (was 100) and no longer reads the pasted source, except for a design from an older compiler.
- New `runtimeHash`.

## Migration

- `20261231235900_popup_library_more.sql`, data only: the 35 styles, sorted after the ones already there. They need this code to play, so both go out together.

## Tests

- `library-more.test.ts`: each style compiles, equals its seed and can be played to the end from its button; tapping, letter order, ranking and months.
- `tests/e2e/popups.spec.ts`: the pictures in the admin and the new styles in a store.
- Every new style was played in Chrome at 1280×720 and 390×760, with a percent offer, "Free shipping over $50" and no offer, and with reduced motion.

## Known issues

- Not tried on a real store or a real phone.
- The library is sent whole to the page that shows it: about 2.3 MB before compression, 160 KB after.
- "POP-002 admin adds an uploaded design" stops at its Connect button on a local run, as it does on `main`; the journeys after it then do not run locally.
