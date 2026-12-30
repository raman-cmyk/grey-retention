# CAMP-UX-019 — Plan a month opens at once

- Status: review
- Branch/worktree: `claude/project-thread-l04sd6`
- Owned paths: `features/campaign-workspace/screen.tsx` (the month window and the "Opening GROS…" lines)
- Owner request (30 Dec): the loading screen of Plan February is ugly, make it better.
- Cause: the window waited for the whole Campaigns page to be read again before it showed Set up, although Set up needs nothing from the chats.
- Delivered: Plan [month] shows Set up at once. What the owner fills in stays when the chats arrive, also when they cannot be read. A saved month plan still has to be read: it shows the GROS mark, the thin moving line and "Opening your plan" in the middle, on step 2. The same mark replaces the bare "Opening GROS…" line in the other Campaigns windows.
- Changed contracts: none. Migrations: none.
- Tests: `screen.test.tsx` (Set up shows without the chats and keeps his choices; a saved plan says it is opening). Looked at with sample data at 1470×775.
- Known issues: saved offers and products still arrive a moment later inside the form.
- Next consumer: none planned.
