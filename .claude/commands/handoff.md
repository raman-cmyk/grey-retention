---
description: Close out a task — write the task's own handoff file in the exact prescribed format.
argument-hint: <TASK-ID> [review|complete|blocked]
---

Write the handoff for: **$ARGUMENTS**

1. Make sure verification has run in this session (use `/verify` first if not). Never mark `complete` without passing evidence; use `review` if CI is still the only proof, and `blocked` if something stops progress.
2. Collect facts: `git branch --show-current`, `git log --oneline main..HEAD`, `git diff --stat main...HEAD`, and any new files in `supabase/migrations/`.
3. Write everything in `docs/handoffs/<TASK-ID>.md` (create it if needed). Do not edit `docs/BUILD_LEDGER.md`: a file every task edits puts all the other pull requests in conflict (CI-007).
4. If a shared contract changed (result/error/env/logging types, provider ports, job contracts, generated types, RLS helpers), add a dated bullet under "Changed contracts" explaining what changed and why.
5. If a new migration was added, record its number under "Migrations".
6. Use exactly this shape:

```text
### YYYY-MM-DD — TASK-ID — task name

- Status: review|complete|blocked
- Branch/worktree:
- Commit(s):
- Changed contracts:
- Migrations:
- Verification run:
- Known issues:
- Next consumer:
```

7. Run `pnpm exec prettier --write docs/handoffs/<TASK-ID>.md`, show the diff, and summarize for the owner in three plain sentences: what works now, what is still simulated or unverified, and what comes next.
