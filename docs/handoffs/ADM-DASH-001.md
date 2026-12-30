# ADM-DASH-001: a real admin Dashboard

### 2026-12-30 — ADM-DASH-001

- Status: review
- Branch/worktree: `claude/project-thread-4q7ba2`
- Commit(s): see the pull request
- Owner's words (30 Dec): "fix the dashboard", with the link to
  `/admin/dashboard`. He did not say what was wrong; the reading below is ours.
- What was wrong: the page held only links the sidebar already has, missed the
  newer pages, and said "Not built yet" about Templates, which has been live
  since 8 December.
- Owned paths: `app/(admin)/admin/dashboard/`,
  `features/admin-console/dashboard*`. `features/admin/screens.tsx` is removed.
- What changed: four numbers (active stores, Klaviyo connected, paying stores,
  AI cost in 30 days), Needs attention, the latest admin actions, and the
  eight stores used last. Every row opens the page where it is fixed.
- Rules: a failed read says so and is never shown as zero or as "Nothing needs
  attention". Paused stores are left out of Needs attention. A model whose
  shutdown date nobody checked stays on Operations only.
- Changed contracts: none; `readOpenTickets` is new in
  `features/admin-console/data.ts`. Migrations: none. Prompts: none.
- Known issues: checked with made-up stores, not with the live ones.
