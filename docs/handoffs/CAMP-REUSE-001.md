# CAMP-REUSE-001 — Use again has its own window

- Status: review
- Branch/worktree: `claude/project-thread-y8ga67`
- Owned paths: `features/campaign-workspace/reuse-*`, `app/api/v1/campaign-reuse/`, `tests/e2e/campaign-reuse.spec.ts`
- Owner request (29 Dec): Use again on a sent campaign opened the "Send an email" setup, to be filled in and designed again. It must be its own window: no change to the design, only a date, with the same segment already chosen and others to pick from.
- Delivered: the window asks for the day, the time and the segment. Schedule copies the sent email from the store's own Klaviyo (its HTML and plain text, subject, preview text, sender, and the segments it left out) into a new campaign, schedules it and reads it back. No AI and no design step.
- Rules kept: owner only, the write lock, Paused, Engaged 90 or 180 day segments only, one campaign a day, the weekly limit, 15 minutes ahead. An email that went to another segment opens with none chosen, and says why.
- Never twice: the same choice (email, segment, day and time) always has the same mark on its Klaviyo campaign, so trying again, a reload or a second tab goes on with that campaign. Its audience, subject and preview, the marks and the free day are read again right before scheduling. Once Klaviyo was asked to schedule and has not confirmed, the window can only check, not schedule.
- Why no job: it is about ten short Klaviyo calls while the owner waits. A stopped request leaves a draft or a scheduled campaign in Klaviyo, and the same choice finds it for 24 hours. There is no lock in our database: two tabs that schedule in the same few seconds, before Klaviyo lists the first campaign, could still both succeed.
- Changed contracts: `CampaignPageData.audiences` added, `CampaignCard.reuse` removed (nothing else used it). `createCampaign` takes `excluded`, and variations carry an optional `sender` (`lib/providers/klaviyo/drafts.ts`). Migrations: none.
- Tests: `reuse-service.test.ts`, `app/api/v1/campaign-reuse/route.test.ts`, `reuse-dialog.test.tsx`, `campaign-reuse.spec.ts`.
- Known issues: not run against a real Klaviyo account. An A/B test sends its first version, the one the campaign window shows. Words, dates and discount codes in the email are not checked again. The original's tracking settings are not copied; the store's Klaviyo defaults apply. The copy is an HTML template in Klaviyo, not a drag-and-drop one.
- Next consumer: none planned.
