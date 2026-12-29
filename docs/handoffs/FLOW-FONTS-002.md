# FLOW-FONTS-002 — A wider list of creative fonts

- Status: review
- Date: 2026-12-29
- Branch: `claude/flow-fonts-002`
- Owned paths: `features/client-design/creative-fonts.ts`, `fontBrief` in `email-fonts.ts`, the font words in both design playbooks, their tests
- Owner request: "find more fonts please, and make sue gros has range".
- Delivered:
  - 97 open Google fonts instead of 33, in 14 feels: luxury, magazine, heritage, warm, clean, sporty, wide, playful, retro, western, typewriter, handwriting, brush and romantic script.
  - Backups for mail apps that load no fonts, for 13 kinds of letters instead of 6. More paid fonts map to their nearest open one.
  - `get_job` gives the list by feel, in a different order for every flow and campaign, so the first names do not end up in every email. Both playbooks tell Claude to read all the feels first.
- Changed contracts: `fonts.creative` in `get_job` is a list of `{ feel, fonts }` with one line per font. Claude names only the family; GROS adds the backup.
- Migrations: none.
- Known limits: not tried with a real Claude. The most is still two creative fonts per flow or campaign.
