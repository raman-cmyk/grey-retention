# SEG-DESCRIBE-001 — Create a segment by describing it

- Status: review
- Branch/worktree: `claude/project-thread-czsprp`
- Owned paths: `features/segments/`, `app/api/v1/campaign-segments/`, `lib/providers/klaviyo/described-segment.ts`, `tests/e2e/describe-segment.ts`
- Owner request (29 Dec): everywhere in Campaigns where he chooses who gets a message, a small AI icon lets him describe the people and have the segment made right there.
- Delivered: the icon in Use again, the Send an email chat, the setup window (one email and a sequence), Steal this email, the finished email window and SMS drafts. He describes the people, reads the rules in plain words, and only Make segment writes to Klaviyo. The new segment is chosen in the window he came from, with its number of people once Klaviyo counted.
- Rules kept: owner only; the Klaviyo write lock; every email segment also needs an open or a click in the last 90 days (180 for people who went quiet), and the box says so and who it leaves out. `safeEngagedName` is unchanged.
- Owner decision (29 Dec, decision card): news about an order, such as a late delivery, may reach buyers who never open emails. Such a segment always carries "ordered in the last 60 days" and its name ends with `· Order update`. A checkbox turns it on; the AI ticks it when his words say so. `sendableName` accepts that name where he chooses who; the planner, the default choice and the Send an email chat leave these names out, so only his click chooses one. A described segment is never the default of another campaign.
- Never twice: a segment of the same name and the same rules is found in Klaviyo and used again (days and lists are compared by meaning). How Klaviyo writes back the new rule kinds was not tried live: at worst a retry makes a second one named "2".
- New segments are kept in `described_segments` and joined to the saved Klaviyo history until the weekly read has them.
- Changed contracts: `SegmentRule` has `bought_product`, `purchased_between` and `viewed`; `KlaviyoClient.createDescribedSegment`; `readKlaviyoHistory` adds the made segments for live stores.
- Migration: `20261231110000_described_segments.sql` (one table, one server-only command).
- Prompt library: `segment-describe`.
- Tests: `features/segments/*.test.ts(x)`, `described-segment.test.ts`, the route test, `described_segments.test.sql`, `campaign-reuse.spec.ts`, `modal-buttons.spec.ts`.
- Known issues: not run against a real Klaviyo account or the live AI. The country and product filters follow Klaviyo's documentation and were not tried live. An order segment is meant for order news only; the words of the email are not checked against that.
- Next consumer: none planned.
