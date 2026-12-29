# CAMP-OPP-001 — Who to email next (the opportunity finder, redesigned)

- Status: review
- Branch: `claude/project-thread-ibjwdo`
- Owned paths: `features/campaign-workspace/opportunities*`, `app/api/v1/campaign-opportunities/`, `features/audiences/suggestions.ts`, the `.opportunities*` rules in `app/styles/campaigns-reference.css`
- Owner request (29 Dec 2026): the opportunities area on Campaigns looks bad before and after the findings show; rethink the design.
- Delivered: the green banner, the "Show findings" button, the table and the loose lines of text are gone. The groups show with the page: a list on the left, the chosen group on the right with its size, the reason, what to send, who is in it, the money and one button, Create email.
- Numbers over a day old are read again by themselves when the owner opens the page (read only; the database claim still allows one read at a time, at most every 12 hours). The page looks every 5 seconds until the read ends, then stops. Teammates never start a read.
- Changed rule: a partial order history no longer blocks Create email. A big store's orders do not all fit in one read, so its groups could never be used here, while Audiences already allowed the same groups. The section says "From your newest N orders". GROS is told since when it saw orders, so it does not write "your first order" to an older customer. Old numbers and a failed read still block the button.
- Fixed on the way: after Create email, the setup form silently chose the engaged 90 days audience instead of the group. It now leaves Who empty and says the group is not a segment in Klaviyo yet. The same happened from Audiences.
- A failed read is tried again when the page opens, 15 minutes later at the soonest (the database rule).
- Contract: `AudienceIntent.ordersSince` (optional) marks a partial read. `CampaignOpportunities` has new fields (`state`, `source`, `stale`, `problem`, `retry`, `send`, `money`); `category`, `canBuild`, `historicalValue` and `warning` are gone. Only this panel used them. The "what to send" lines moved from the Audiences screen to `features/audiences/suggestions.ts`, shared by both. Migrations: none.
- Tests: `opportunities.test.ts`, `opportunities-panel.test.tsx`.
- Known issues: GROS does not make the Klaviyo segment for a group; the owner picks a saved audience or makes it in Klaviyo. Checked in the browser with made-up customers, not with a real store.
- Not here: the holiday color and place are in CAMP-HOLIDAY-001 (PR 1104).
