# CAMP-UX-016 — The push to Klaviyo has its own screens

- Status: review
- Branch/worktree: `claude/project-thread-6cmj8i`
- Owned paths: `features/email-replica/delivery-view.tsx`, `campaign-modal.tsx`, `campaign-modal.css`, `campaign-contract.ts`
- Owner request (28 Dec): design the moment an email is put in Klaviyo, and fix the broken window after it.
- Delivered: one layout (email on the left, facts and buttons on the right) for the last look before scheduling, the push itself, the scheduled email, the pull back to draft and a push Klaviyo did not confirm. The four steps shown during the push come from what the worker really saved; nothing is timed or guessed. The send time reads "Fri, Jan 1 at 10:00 AM, New York time" and comes from the moment sent to Klaviyo. When Klaviyo refuses, the owner is back on Approve with the reason on top.
- Also: an original email that cannot be shown says so, instead of "Opening reference…" for ever.
- Changed contracts: `ReferenceCampaignView.delivery` (optional, `deliveryProgress` in `campaign-contract.ts`). `whenLabel` moved to `features/campaign-workspace/when-label.ts`. Migrations: none.
- Tests: `delivery-progress.test.ts`, `use-reference.test.tsx`.
- Known issues: checked with sample data, not with a real push. Older campaign builds (`BuildDeliveryControl`) keep their plain status line.
- Next consumer: none planned.
