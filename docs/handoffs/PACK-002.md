# PACK-002: the whole design pack on the Design pack page

### 2026-12-30 — PACK-002

- Status: review
- Branch/worktree: `claude/project-thread-rhgwxl`
- Commit(s): see the pull request
- Owner's words (30 Dec): no Build flows button and no green section on this
  page; pick a different template on the page; the whole designs of the pack
  visible when it opens.
- Owned paths: `app/(gros)/journey/design/`, `features/journey/pack-screen.tsx`,
  `features/design-packs/gallery.tsx`,
  `features/admin-email-catalog/email-picture.tsx` (the new `whole` option).
- What changed:
  - The page opens on the store's own pack with every email from top to
    bottom, three in a row. A click still opens one larger.
  - The packs are a list on the left. A click shows a pack; only Use this pack
    changes the store's choice.
  - Our choice: the six simple styles stay in the list under the packs of real
    emails. Before, one published pack hid them, so there was nothing else to
    pick.
  - `/journey/design/<packId>` sends people to `/journey/design?pack=<packId>`.
- Security: the HTML of a pack email is measured through `allow-same-origin`
  without `allow-scripts`, as `features/journey/email-frame.tsx` does. Scripts,
  forms and links stay off in it.
- Changed contracts: none. Migrations: none. Prompts: none.
- Verification run: format, lint, typecheck, unit tests, build, and the
  browser journeys PACK-001 and FLOW-105 on a local Supabase.
- Known issues: checked with made-up packs, not with the packs on the live app.
- Next consumer: link to one pack with `packHref` in `parts.tsx`.
