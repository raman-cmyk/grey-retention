# CAMP-NEXT-001 — What to send next

- Status: review. Built on CAMP-SEND-001 (PR 1112); merge after it.
- Branch: `claude/project-thread-ibjwdo`
- Owned paths: `features/campaign-workspace/next-ideas*`, `app/api/v1/campaign-opportunities/`, `features/journey/missing*`, `features/journey/cross-sell-read.ts`, the `.opportunities*` rules in `app/styles/campaigns-reference.css`
- Owner request (29 Dec 2026): replace "Who to email next" with one-time campaign ideas; move everything one person's timing starts to Flows as a gap check; Create email goes straight to the matching designs.
- Delivered on Campaigns: up to six ideas from coming dates, new products, restocks, approved angles, past winners, one cross-sell pair, and calendar gaps (three offers in a row, or nothing planned for 10 days). Each has a reason, an audience, a free day and an offer or none. Rules in code only, no AI.
- Audience: the engaged 90 days segment. Only the cross-sell has a smaller group. GROS cannot make that segment in Klaviyo yet, so Check leaves "who gets it" empty and says so.
- Offers: a sale day gets the smallest working code. A past offer winner gets one only when the last offer is 14 days old. Everything else has none.
- Not repeated: a product, date, angle or subject in an email of the last 30 days or on the calendar. The cross-sell pair is one campaign ever.
- Money: engaged people times the middle revenue per recipient of at least three similar past emails with the same offer or no offer. Otherwise no number. Never the repeat rate, and never for the cross-sell group.
- Delivered on Flows: "You're missing this flow" for welcome, abandoned cart, next order and win back, only when every flow was read and no live flow does the job. After the cross-sell campaign, also the flow for new buyers of that pair.
- Contract: `SendAnswers` has optional `title`, `who`, `holiday`; `CampaignCard.setupTitle`; `JourneyMap.afterOrder`. The endpoint now answers `NextIdeas`.
- Migration: `20261231050000_product_restocked.sql` adds `products.restocked_at` and its trigger. Restocks are known only from the first catalog read after it.
- Tests: `next-ideas.test.ts`, `next-ideas-panel.test.tsx`, `missing.test.ts`, `screen.test.tsx`, `journey.test.tsx`, `product_restocked.test.sql`.
- Known issues: checked with made-up data, not with a real store. Whether an email is an offer comes from its subject and preview. Audiences still lists its customer groups.
