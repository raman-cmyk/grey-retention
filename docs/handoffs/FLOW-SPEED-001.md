# FLOW-SPEED-001 — The Flows pages open at once

Date: 2026-12-29

- Status: review
- Branch: `claude/project-thread-hxbm96`, from `main` at `3308152`
- Owned paths: `features/journey/kept-reads*.ts`, `fresh-soon.tsx`, `recall` and the views in `read.ts`, `site-popups-read.ts`
- Owner request: the journey pages take a massive time to load.
- Why it was slow: Journey, Live flows, Templates and Setup waited for a read of every flow in Klaviyo (one request per flow, about 3 a second, at most 25 seconds). What was read stayed only in the memory of one server for ten minutes, so the next server, and every release, read it all again while the owner waited.
- Delivered: the last read is kept in the database. A page shows it at once. When it is older than ten minutes, the new read runs after the page is sent; the page says "From Klaviyo, 3 hours ago. Getting the newest now" and shows the new read by itself. The totals on Live flows, the Klaviyo popups and the popup apps on the website are kept the same way. Home reads the flows of a store that has no copy yet (or one older than a day).
- Rules: a copy older than 7 days is not shown. Build and "Check now" never use an older copy. Turning a flow on or off forgets the copy, and a read that was under way on any server does not bring it back: the database decides by when each read began. A new read with holes does not replace a whole one for a day. A key that stopped working removes the copy, so the page says to reconnect. Another Klaviyo account never sees the older one's copy. Sample stores keep nothing.
- Migration: `20261231130000_journey_reads.sql` (table `journey_reads`, commands `keep_journey_read` and `forget_journey_read`, service role only). No customer data is in it.
- Changed contracts: `forgetFlows` is async; `journeyView` takes `{ fresh }` and returns `updating` and `at`; `liveView` returns them too. When the shape of what is kept changes, raise `shape` in `kept-reads.ts`.
- Generated types were not refreshed (the committed file is behind and the refresh changes unrelated code); `kept-reads-db.ts` types the table, as `insights-db.ts` does.
- Tests: `kept-reads.test.ts`, `fresh-soon.test.tsx`, `supabase/tests/journey_reads.test.sql`.
- Measured with a made-up store of 21 flows and slow answers, against the local database: the read behind Live flows took 15.7 seconds without a copy and about 0.01 seconds with one. The real store was not measured.
- Known limits: a store without a copy still waits once, unless Home was opened before. The first open after this release is such a time.
