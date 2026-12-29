# POP-SPLIT-001 — The owner's own popup layout, with three styles

- Status: approved by the owner on 29 December 2026; merging, then the migration runs on the live database
- Branch/worktree: `claude/popup-library`
- Owner request: build his popup layout into the Popups page and try it with one card pick, one quiz and one offer before the rest.
- What he sees: Pick a card, Quick quiz and Welcome offer first under "Or start with a popup". Photo left and one colour right on a computer, one solid block on a phone. One thing per page: the game, questions or offer; the reward; the email; the phone number; the welcome. The editor has a tab for each page.
- Changed contracts: a template's schema may say `layout: "split"` and carry its own words (`copy`); popup content may carry `phoneImage`. `popupSteps` (`steps.ts`) is the one list of a popup's pages. Other styles render as before.
- The phone number: the email is saved first. The phone page sends the same submission again; `add_popup_signup_phone` adds the number and its consent words once, within an hour, for the same popup, submission and email address. Klaviyo then gets the text consent alone when it already has the email, so a double opt-in list does not confirm twice.
- Migrations: `20261231070000_popup_split_layout.sql` (the function, and the three styles published). Run it after the deploy: older code cannot draw the split layout.
- Tests: `split.test.ts`, `seed.test.ts`, `public.test.ts`, `subscribe.test.ts`, `editor.test.tsx`; `popup_split_layout.test.sql`. Walked in Chrome at 1280×720 and 390×760 with a dark brand, a light brand and a brand without photo or offer.
- Known issues: not tried on a real store, a real Klaviyo account or a real phone. The end-to-end tests were not run here (they need a full local Supabase). The wording for texts is the owner's own; it was not checked by a lawyer.
- Next consumer: the other popup designs in the same layout, with new games.
