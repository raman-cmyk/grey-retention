# CAMP-HOLIDAY-002 — Holidays without the red

- Status: review
- Branch/worktree: `claude/holiday-look-179852650112891`
- Owned paths: `.campaign-holiday` and `.campaign-list-holiday` in `app/styles/campaigns-reference.css`, the date cell of `features/campaign-workspace/campaign-list.tsx`
- Owner request (29 Dec): the red holidays make the page look bad; use another color and a better look. In the list the holiday belongs under the date, not under the campaign.
- Delivered: in the calendar an upcoming holiday is a small green button, because it opens Holiday designs. A past one is quiet gray text, because it cannot be clicked. In the list the holiday sits under the date in dark green; two holidays on one day are both named. A long name that does not fit next to the day number goes below it.
- Changed contracts: none. Migrations: none.
- Tests: `screen.test.tsx`; the calendar and list were looked at in the running app with made-up campaigns, the calendar also at 1024 and 1280 pixels wide with long names.
- Known issues: none.
- Next consumer: none planned.
