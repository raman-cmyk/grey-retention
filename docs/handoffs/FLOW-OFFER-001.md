# FLOW-OFFER-001 — Flow messages need no fact approval, and win-back emails carry the store's offer

Date: 2026-12-29

- Status: review
- Branch: `claude/project-thread-sjgnwc`, from `main` at `3308152`
- Owned paths: `features/journey/{flow-offer,step,text-step,recipes,recipes-more,untrue}.ts`, the flow parts of `features/client-design/{engine,qa,copy,skill-review,campaign-direction,mcp}.ts`, `factRules` in `features/copy-qa/check.ts`, `features/admin-console/prompt-guides.ts`
- Owner request: GROS must not have to approve facts in a flow, also when they do not match its approved facts; and a "Last try" email should have used an offer.
- What was wrong: every flow had a fixed "no discount" direction, whatever codes the store had, and the checks refused a code. A fact, a printed label word or a content flag that was not on the approved list failed the email.
- Facts: in flow emails and flow texts the fact rules of copy QA (`factRules`), review counts, content flags and words printed on pictures no longer raise an issue. Claude is told not to hold an email for a fact and to make up no numbers, reviews or health claims. Nothing in GROS checks that a fact is true there any more.
- Still checked: links, prices, products, pictures, dates and deadlines, the store's banned words, codes and discounts, and what cannot be true for this reader (such as "your first order" in Last try). Campaigns are unchanged.
- Offer: both emails of Last try carry the highest code, the second email of Win back the lowest of at least 10%. Only a code that works, is within the max discount and has no end date, because a flow keeps sending. Codes named for newcomers (WELCOME10) are used last. No fitting code: the email is made without one, and `flow_step.offer_note` makes Claude tell the owner what to add. GROS never makes up a code.
- Second owner request, same day: the design looked basic. Causes found in the code: (1) a design may hold no style element, so no web font ever loaded and every email fell back to Arial; the playbook also forbade the pack's serif when the brand has none; (2) a pack email reached Claude as one tall, shrunken picture; (3) a site photo with any readable label, such as a person holding the jar, was reference only; (4) the playbook and the Last try recipe asked for a short note, and the design scored itself; (5) the preview was not shown next to the pack.
- Design: GROS adds the font files (`flow-fonts.ts`, `<style data-gros-fonts>`; only @font-face rules, at most six files) for families the design names: the brand's own, common store fonts, or four open serifs from Google Fonts. `get_job` and `open_pack_email` show a pack email whole and in parts. `preview_design` returns the closest pack email last. Photos with a small label are allowed in flow emails. The playbook asks for a hero and three to five sections in at least two layouts. `checkFlowRichness` asks once for four sections and two pictures.
- Fonts, safety: the style goes in the head the parser finds, only `emailAddresses(html, true)` (saving a flow) accepts it, and only when it holds nothing but font files; a campaign that holds one is still refused. Every family a design names gets its regular and bold before one family takes all six. A font file that is down is skipped in the preview and never fails the email.
- Percents: `percent_offer` needs offer words; a percent of 90 or more is always read as a fact.
- Changes by chat: the offer may be added, moved or taken out, and an email made without one is not forced to get one.
- Changed contracts: `flow_step.offer` in `get_job` is `'none'` or `{ code, percent }`, with `offer_note`. `campaignDirectionIssues` has an optional last argument. Prompts `client-claude-flow-email` and `client-claude-flow-text` are version `2026-12-29.2`: an admin edit of an older version has to be made again.
- Migrations: none.
- Tests: `flow-offer.test.ts`, `flow-fonts.test.ts`, `flow-submit.test.ts`, `skill-review.test.ts`, `step.test.ts`.
- Known issues: not tried with a real Claude or a real store. When the owner ends a code after the flow is on, the live email keeps showing it: GROS does not warn yet. GROS does not know whether a code is limited to a first order.
- Gmail and Outlook do not load web fonts: there the headline is Georgia or Arial. Apple Mail and iPhone show the real font. GROS still makes a new picture only when no usable one exists, so a store without photos of people keeps plainer emails.
- Next consumer: a warning on the flow page when the code of a live flow stops working.
