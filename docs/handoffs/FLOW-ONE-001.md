# FLOW-ONE-001: Flows on one page

### 2026-12-29 — FLOW-ONE-001 — Journey and Live flows on one page

- Status: review
- Branch/worktree: `claude/project-thread-aofg08`
- Commit(s): see the pull request
- Owner's decisions (29 Dec): Journey and Live flows are one page; it shows how
  many of the kinds of flow are built, per group of customers, with the missing
  ones to add; templates are a window, not a page; Design pack and Setup are
  buttons that open a page; an icon next to the days opens the numbers.
- Owned paths: `features/journey/` (`flows-screen`, `flows-browser`,
  `flow-types`, `templates-modal`, `template-next`, `missing`, `back-to-list`,
  `parts`), `app/(gros)/journey/`.
- What changed:
  - `/journey` holds everything. What is chosen stays in the address (`days`,
    `stage`, `type`, `show`, `find`, `numbers`, `add`). Only the days ask the
    server.
  - `/journey/live`, `/journey/templates` and `/journey/templates/<key>` send
    people on to `/journey`, so old links work.
  - The 22 kinds of flow come from the slots in `map.ts`. A draft, and a kind
    another flow of the store covers, count as built. When not every flow was
    read, the page says "found" and offers nothing to build.
- Changed contracts: none.
- Migrations: none.
- Prompts: none changed.
- Verification run: format, lint, typecheck, unit tests and build. The browser
  journeys FLOW-101, FLOW-102, FLOW-105 and the design pack one were updated;
  they need Docker, so CI runs them.
- Known issues: checked with sample data only, not with a real store.
- Next consumer: anyone who links to a flow list uses `/journey`; a link to a
  template uses `addHref` in `parts.tsx`.
