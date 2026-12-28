# CAMP-UX-015 — The campaign window shows the email

- Status: review
- Branch/worktree: `claude/project-thread-nkbups`
- Owner request (28 Dec): the window of a sent campaign is bad and does not show the design.
- Cause: campaigns that live only in Klaviyo (sent, scheduled, draft) had no HTML in GROS, so the window said "Design not created yet".
- Delivered: opening one reads its email from the workspace's own Klaviyo account (`GET /api/v1/campaign-designs/[messageId]`: two reads, nothing written or stored), made safe and shown in a frame that runs nothing. New layout for every campaign window: the email on the left, numbers, subject and buttons on the right, always in view. The progress bar is gone from sent campaigns, and so is "View full results", which opened a page with the same numbers. That page now shows the email too.
- Changed contracts: `CampaignCard.klaviyoMessageId` (optional). Migrations: none.
- Tests: `klaviyo-design.test.ts`, `campaign-design.test.tsx`, the route test, `screen.test.tsx`.
- Known issues: not opened with a real Klaviyo account. An A/B test shows its first version. A personal tag shows its fallback, and an if/else its first part.
- Next consumer: none planned.
