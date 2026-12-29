# NAV-STATUS-001 — Klaviyo and Claude status in the top bar

- Status: review
- Branch/worktree: `claude/project-thread-6necer`
- Owned paths: `components/gros/connection-marks.tsx`, `features/connections/status*`, `features/klaviyo-mirror/auto-sync.tsx`, `app/api/v1/connections`
- Delivered: two small logos with a dot in the top bar of every member page. Green is active; orange with a faded logo is not; grey is not known. Hover says it in words. A click on Klaviyo syncs campaigns while it is connected, otherwise it opens Connections; Claude opens its settings page. The two buttons left the Campaigns toolbar.
- Changed contracts: new `GET /api/v1/connections` (the signed-in member's own workspace; Claude only for an owner, about their own sign-in). Claude counts as active when it checked for jobs in the last 24 hours. Klaviyo counts as active when its key works and the last campaign pull did not fail. `KlaviyoSyncPill` became `KlaviyoAutoSync`, which draws nothing and still syncs when Campaigns opens. `campaignClaudeActivity` was removed. New color token `--active`.
- Migrations: none.
- Tests: `components/gros/connection-marks.test.tsx`, `features/connections/status.test.ts`, `features/klaviyo-mirror/auto-sync.test.tsx`.
- Known issues: the status comes from saved records, so a key that Klaviyo ended a moment ago shows after the next sync (hourly, or when Campaigns opens).
- Next consumer: none.
