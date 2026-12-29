# SEG-DESCRIBE-001 — Create a segment by describing it

- Status: review
- Branch/worktree: `claude/project-thread-czsprp`
- Owned paths: `features/segments/`, `app/api/v1/campaign-segments/`, `lib/providers/klaviyo/described-segment.ts`, `tests/e2e/describe-segment.ts`
- Owner request (29 Dec): everywhere in Campaigns where he chooses who gets a message, a small AI icon lets him describe the people and have the segment made right there.
- Delivered: the icon in Use again, the Send an email chat, the setup window (one email and a sequence), Steal this email, the finished email window and SMS drafts. He describes the people and presses Make segment: one step (his words, 29 Dec, 16:04 UTC). The rules are shown once it is made. When a part of his words cannot become a rule, nothing is made and the box says which part. The new segment is chosen in the window he came from, with its number of people once Klaviyo counted.
- Owner decision (29 Dec, 15:50 UTC, his words): the box is super simple, without a tick box or "Engaged 90 days" in the name, and people who bought get his emails whether or not they open them. This replaces his earlier card answer about order news.
- Rules kept: owner only; the Klaviyo write lock; Klaviyo leaves out people who unsubscribed. A group described as anything other than buyers still needs an open or a click in the last 90 days (180 for people who went quiet), shown as one of its rules.
- A described segment is known by its id in `described_segments`, never by its name. `sendable` accepts those for email beside the Engaged 90 and 180 names. The planner leaves them out, one for SMS is never offered to an email, and none is the default of another campaign.
- Never twice: a segment of the same name and the same rules is found in Klaviyo and used again (days and lists are compared by meaning). How Klaviyo writes back the new rule kinds was not tried live: at worst a retry makes a second one named "2".
- New segments are kept in `described_segments` and joined to the saved Klaviyo history until the weekly read has them.
- Changed contracts: `SegmentRule` has `bought_product`, `purchased_between` and `viewed`; `KlaviyoClient.createDescribedSegment`; `readKlaviyoHistory` adds the made segments for live stores.
- Migration: `20261231140000_described_segments.sql` (one table, one server-only command).
- Prompt library: `segment-describe`.
- Tests: `features/segments/*.test.ts(x)`, `described-segment.test.ts`, the route test, `described_segments.test.sql`, `campaign-reuse.spec.ts`, `modal-buttons.spec.ts`.
- Known issues: not run against a real Klaviyo account or the live AI. The country and product filters follow Klaviyo's documentation and were not tried live. A group of old buyers can hold many people who never open; the box does not warn about it.
- Next consumer: none planned.

## With CAMP-SEQ-CHAT-001

The Launch a sequence chat uses the same chat, so it has the icon too. The
window around it keeps its own copy of the store's audiences: `onStore` now
also runs after a segment is made, or Next would stay off. The browser journey
in `modal-buttons.spec.ts` covers it.

## SEG-DESCRIBE-002: GROS makes the segment itself

- Owner request (29 Dec, 17:46 UTC): "lemme make a segment foe that specific group of customers done". Before, the Send an email chat understood the group but only said that no segment matches.
- When he names a group himself and no segment is that group, the chat makes it in Klaviyo without a press, says what it made with its rules, shows how many people match and goes on. When it fails, the reason shows with Make this segment to try again. A group that is only an idea of GROS, or that he only asked about, waits for that press.
- The chat holds the making, not the card: typing on or pressing Change never makes it twice, and a group he chose himself meanwhile stays chosen. A segment that matches nobody is asked again.
- `purchased_between` may have no last day (`to: null`): "bought from the 20th" also takes orders still to come. Klaviyo gets its documented static `after` filter.
- GROS's answers show `&#39;` as an apostrophe.
- No migration. Not tried with the real Klaviyo or the live AI.
- The rest of the Send an email conversation (discount question, text or design, skipped steps) belongs to the GROS-ASK thread.
