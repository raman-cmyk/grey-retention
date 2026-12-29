### 2026-12-29 — ANGLE-009 — The words on the pictures of past emails

- Status: review
- Branch/worktree: `claude/angle-009-pictures-1798560409`
- Owned paths: `features/angles/email-pictures.ts`, `features/angles/email-picture-reader.ts`, `features/angles/email-worker.ts`, `features/angles/live.ts`, `app/(gros)/brand/angles/page.tsx` (its time limit).
- Why: the first live reading with `email-angles-v6` (ANGLE-007) found an angle for 1 of 8 emails. All readings together show that for most emails the only sentence ever copied was the store's slogan, so the emails are most likely pictures with the words inside them. GROS read only the text and the alt text. The owner asked for the pictures to be read too.
- What it does: before a sent email's angle is looked for, its pictures are opened once (GET only, public https addresses only, icons left out), put under each other, cut in at most eight sheets and read by one call of the new `email-picture-reader` (tier `label`). The words are kept on the email (`picture_words`), so a later reading never opens or pays for the pictures again. The angle reader gets them before the email's text, with room of their own; its prompt is the same.
- When it goes wrong: an email waits for its pictures at most three tries, about an hour apart, and is then read from its text alone, as before. When a whole group of five fails, no more pictures are opened in that run, and emails whose pictures were read still get their angle. A spent budget and Klaviyo being down count against no email. With no AI that can see, nothing changes.
- To read an email's pictures again: set `pictures_read_at` to null and `picture_tries` to 0, next to `angle_read_at` and `angle_tries`.
- Time: opening Brand → Angles may now work for 240 s (page limit 300 s, as Plan has), enough for about 35 emails. The scheduled run keeps its 54 s: it reads the angles of emails that are ready first, and pictures when there is time. The workflow file is unchanged.
- Changed contracts: `AngleReadDeps.lookFor` (optional). New prompt library entry `email-picture-reader` with its guide and owner words.
- Migrations: `20261231150000_sent_email_picture_words.sql` (three columns on `klaviyo_campaigns`, additive).
- Verification run: see the pull request. A made-up picture email of 1200 px wide stays easy to read on its sheet.
- Known issues: not tried on the live AI before the deploy. A long AI outage (three tries over two hours or more) leaves the emails tried in it to their text alone; they are the ones with `picture_tries = 3` and no `pictures_read_at`. Emails read before this change are read again only when they are marked for it. Klaviyo's dynamic product blocks have no picture address and are skipped.
- Next consumer: none.
