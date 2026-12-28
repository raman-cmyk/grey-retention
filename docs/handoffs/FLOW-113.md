# FLOW-113 — Only people who agreed

Date: 2026-12-28

- Status: review
- Branch/worktree: `claude/flow-113-consent-17984898114905` (on top of FLOW-112)
- Delivered: every email of the flows built on the Flows page goes only to people who agreed to marketing emails by the time it is sent, Thank you too. Win back and Last try also leave out people with a running subscription, whose next box can be months away. The flow's page says who gets it in one line. Turn on refuses a flow with an email that lost the rule on who agreed (not the one on subscriptions), and says what to do.
- Changed contracts: see below. No prompt change.
- Migrations: none.
- Tests: `lib/providers/klaviyo/journey-flow.test.ts`, `save`, `sending` and `built` tests; browser test in `tests/e2e/journey.spec.ts`. The rules match the types in Klaviyo's own package for revision 2026-10-15; no real account was used.
- Known issues: that Klaviyo checks an email's own filter right before sending comes from its help pages; prove it with a test profile before the first flow is turned on (plan, "Must be proved first" 7). Klaviyo cannot ask which came last, so someone who cancelled one subscription and has another with more than about a month to the next box can get Win back. When the store sends no cancelled subscriptions, nobody who ever subscribed gets it, and Save says so. A store that sends no subscription events at all has no such rule. The welcome email of a GROS popup has no rule of its own: its sign-ups agreed in the popup, but someone added to the same list another way also gets it.
- Next consumer: Build for the remaining places (FLOW-114).

## Changed contracts

Every email of a flow GROS makes from the Flows page carries `profile-marketing-consent` (email, can receive, subscribed) in its own `additional_filters`; `journeyFlowBody` adds it and takes no option to leave it out. It sits on the email and not in the flow's profile filter, because Klaviyo checks that one at the start too, and someone who agrees or cancels later would never come in. Turn on reads the flow again and refuses one with an email without that rule (`onlyWhoAgreed`). Owner's decision of 28 Dec 2026. The popup welcome email (`welcomeFlowBody`) stays without it (owner, same day: "Leave popups as they are"). A recipe may say `noSubscribers`: each email then also asks, per event that starts a subscription, "never did it, or cancelled one at least once", and that no next box was announced in the last 35 days.
