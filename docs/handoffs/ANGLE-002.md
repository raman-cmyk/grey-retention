### 2026-12-28 — ANGLE-002 — Use approved angles in planning and design

- Status: review
- Branch/worktree: `claude/angle-002-use`
- Owned paths: `features/angles` (`pick.ts`, `use.ts`, `in-time.ts`, `read.ts`); narrow changes in `features/client-design`, `features/strategy`, the campaign setups in `features/campaign-workspace`, the reference choice in `features/email-build` and the GROS chat.
- The rules are code (`features/angles/pick.ts`): the order is who, product, angle, offer, design. One angle per email; about 50% main, 30% supporting and 20% test over the last ten; never the angle of the email before or after (emails within 12 hours are one moment; a moved email counts on its new day, a deleted one no longer, one without a date after the last decided); a niche angle only for a segment whose name says those people and no others; an angle about another product is left out. When no angle fits, the email is made as before.
- Order of say: the owner's own words, then an approved angle, then the reference email's idea. When his words hold an approved angle it is counted as that one. Text GROS filled in for him (`prefill` on a setup) and the bare launch facts of a sequence (price, date, audience) are not his idea.
- Claude designs: the angle is picked once, when Claude first claims the job, and saved with its proof in `campaign_direction.approved_angle` (`get_job`, `get_campaign_context`). The proof is for judgment only and never printed.
- 15-day plan: code puts the angles on the checked plan. A founder angle becomes a plain letter, within the one-in-three limit for text emails; the reference choice prefers sections that suit the angle. Campaign setups: each email without the owner's own idea gets one; the angles are read once and wait at most six seconds. GROS chat: the workspace read lists the approved angles and the order to use them in.
- A campaign created before the approval keeps what it had. An email of a flow (FLOW-102) keeps its fixed direction and never takes or counts an angle. Nothing scheduled, planned or in Klaviyo is changed.
- Without an approved angle, or when angles cannot be read, every path works as before; `/plan` shows the owner "Approve your angles". It never holds a campaign.
- Changed contracts: new table `brand_angle_uses`; new RPC `use_brand_angle` (service role); optional `approvedAngle` on planned slots; optional `approved_angle` on the campaign direction; optional `prefill` on a campaign setup; design playbook `2026-12-28.20`; `gros-assistant` `2026-12-28.2`.
- Migrations: `20261231020000_brand_angle_uses.sql` (additive).
- Verification run: see the pull request.
- Known issues: a segment is matched by its name only, so a niche angle needs the same words in both. In a chat plan the order is advice to the model; the design step counts what was used.
- Next consumer: none.
