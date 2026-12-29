# CAMP-HOLIDAY-001 — A red holiday opens Holiday designs

- Status: review
- Branch/worktree: `claude/project-thread-cct9pe`
- Owned paths: `features/campaign-workspace/holiday-match.ts`, `holiday-offer.tsx`, the holiday parts of `design-search.ts`, `design-finder.tsx`, `screen.tsx` and `creation.ts`
- Owner request (29 Dec): a click on the red holiday on the calendar goes straight to Holiday designs, and GROS asks if a special offer is planned.
- Delivered: the red name opens "Holiday designs" for that day (`/plan?…&gallery=1&holiday=1`, so a reload keeps it). Emails of that holiday come first. When there are fewer than four, other holidays fill the list under their own heading. The question "Are you planning a special offer for …?" sits on top: Yes lists the owner's own usable codes that still work on that day, No offer leaves it out. The answer, the day and a short brief go into the Check step. Not answered means no offer.
- Sources: followed brands, the niche brands GROS suggests, and the email library of the store's industry. These are the same three places `readReferenceOriginal` allows, so a design shown here can be built. Read only, no AI call, so no prompt library entry.
- Changed contracts: `CampaignOpening.holiday`, `CampaignDesign.otherHoliday`, `LibraryItem.catalog.moment` (all optional). Migrations: none.
- Tests: `holiday-match.test.ts`, `holiday-offer.test.tsx`, `design-search.test.ts`, `design-finder.test.tsx`, `screen.test.tsx`, `tests/e2e/holiday-designs.spec.ts`.
- Known issues: past holidays stay switched off, like past days. The number on a day still opens "Send an email". Holidays are found by their words in the subject or opening text, so an email that never names the day is not found. Checked with made-up emails, not with a real store's library.
- Next consumer: none planned.
