# KLV-DEL-001 — Deleted in Klaviyo, so deleted here too

- Status: review
- Branch/worktree: `claude/project-thread-hsk3nn`
- Owner request (28 Dec): GROS pushed a campaign, he deleted it in Klaviyo, and GROS showed "Needs you · Klaviyo did not confirm the pullback". It must say the campaign was deleted in Klaviyo, so it was deleted here too.
- Cause: a campaign Klaviyo no longer has was treated like a pullback with an unknown outcome, and stayed on the plan for good.
- Delivered: `checkKlaviyoDeletions` asks Klaviyo about GROS's own scheduled or uncertain campaigns, after each campaign pull (opening Campaigns, and hourly) and when the owner clicks delete. Gone from Klaviyo: removed from the plan, its day is free, and Campaigns says why until he clicks OK. A delete Klaviyo had not confirmed also finishes when Klaviyo shows it as a draft or cancelled.
- Safety: only a 404 or 410 for both the message and its campaign counts as deleted. A timeout, a refused key or a missing permission changes nothing. A Klaviyo account connected again after the campaign was made proves nothing either, so that campaign stays.
- Changed contracts: `SyncDeps.settle` (optional), `CampaignPageData.deletedInKlaviyo`, a `seen` operation and `gone` answer in `campaignRemovalAction`.
- Migration: `20261230221000_klaviyo_deleted_campaigns.sql` adds `campaign_list_removals.asked_at` and `settle_klaviyo_removal` (server only). Choose its final number at merge (D24).
- Tests: `removal-check.test.ts`, `screen.test.tsx`, `campaign_list_removals.test.sql`.
- Known issues: not run against a real Klaviyo account. A campaign made only in Klaviyo and deleted there leaves the calendar without a note, as before.
- Next consumer: none planned.
