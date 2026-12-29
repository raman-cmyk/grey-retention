# FLOW-DESIGN-001 — Flow emails are written first, then designed in the design pack

Date: 2026-12-29

- Status: review
- Branch: `claude/project-thread-sjgnwc`, from `main` at `dbe2979`
- Owned paths: `features/journey/{flow-pack,step}.ts`, the flow email part of `features/client-design/{engine,skill,skill-review,contracts,store,background,reusable-product-artwork,mcp,image-tool-policy}.ts`, `features/admin-console/{agents,prompt-guides}.ts`, the scheduled task text in `app/(gros)/settings/claude/page.tsx`
- Owner request: Claude opened the "steal-email-design" skill for a flow email. It should use the chosen design pack, write the copy and design the flow from it.
- What was wrong: the flow link reused the clone prompt with one sentence added. Claude got one email of the pack as "the reference", was told to copy it section by section and was scored on how close the copy was. It never knew there was a pack.
- Delivered: a flow email has its own complete playbook, given by the GROS connector. No installed skill is needed. Order: the reader's moment, the words (`review_copy`), then the design in the pack's look. `get_job` names the pack and lists its emails, with the closest one as a picture; the new tool `open_pack_email` shows the others. It also gives the subject and preview of the emails already made for the flow.
- Which pack: until one email of the flow is made, the pack the owner has now, also when the flow was built before that choice. After that, every email keeps the look of the first (`flow_pack` in the claim). An email made without a pack has no look to keep, so a pack chosen later is used for the next ones.
- Checks: `flow_review` instead of `skill_review` (the moment 30, the pack 30, hierarchy 25, spacing 15; below 80 GROS asks once for a better version, then takes it). Removed for flow emails: hashes of the skill, section map, height compared with the reference, large picture near the top. All product, price, link, claim, copy, logo and flow checks stay.
- Changed contracts: `submit_design` takes `flow_review`; the skill hashes of the two image tools are optional; a flow claim has `flow_design: 1` and no `skill_pack`. Claims open during the release keep the old way. Prompt `client-claude-flow-email` is a full playbook now, version `2026-12-29.1`: edits to `client-claude-email-design` no longer change flow emails, and an admin edit of the older version has to be made again.
- Migrations: none.
- Tests: `flow-pack.test.ts`, `context-tools.test.ts`, `skill-review.test.ts`, `mcp.test.ts`, `prompt-inventory.test.ts`.
- Known issues: not tried with a real Claude or a real store. A Claude that connected GROS earlier may need to reconnect to see `open_pack_email` and `flow_review`; without it the draft is saved with a note to reconnect. A scheduled Claude task copied from Settings before this change still names the skill for every job: copy it again. Each email is still its own Claude chat.
- Next consumer: one Claude chat that makes all emails of a flow.
