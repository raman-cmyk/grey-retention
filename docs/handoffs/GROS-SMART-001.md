# GROS-SMART-001: GROS answers more of what owners really ask

- Status: part 1 ready for review; more parts follow (one scenario at a time)
- Branch: `claude/modest-mendel-ghvg3o`
- Owned paths: `features/gros/{store-reads,sent-emails,app-pages}.ts`, the TOOLS, EVERYDAY QUESTIONS and APP PAGES parts of `features/gros/agent.ts`, `features/gros/model-route.ts`; `campaignCalendar` in `features/campaign-workspace/data.ts` (split out of `campaignPageData`, same result for the page)
- Owner request (29 Dec): make GROS smarter everywhere it is a conversation. Think how brand owners use it. More scenarios, few or no screen changes.

## Done

### 1. It can see the store's own saved records (29 Dec)

Six new reads for Ask GROS. They use what the app already saved: no Klaviyo call, no paid analytics question, no migration.

| Read           | Owner asks                                          | Source                                            |
| -------------- | --------------------------------------------------- | ------------------------------------------------- |
| `calendar`     | "What goes out this week?", "why did it not send?"  | the same cards as the Campaigns page              |
| `sent_emails`  | "How did last month go?", "what worked best?"       | saved Klaviyo history of a year                   |
| `flow_results` | "How are my flows doing?"                           | the same history, 90 days                         |
| `customers`    | "Who are my best customers?", "who stopped buying?" | `customer_insights` (counts only, never a person) |
| `store_status` | "Is everything ok?", "what do you need from me?"    | the needs list                                    |
| `learned`      | "What did you learn about my store?"                | what GROS learned, and the owner's own hard rules |

- The worker has no row rules. Every read names the workspace; private work also names the person who asked. Plans kept only in someone's chat are never read.
- Private work stays private. Everyone who can see a chat can read its saved turns, so the calendar result is never saved with the turn (`neverSaved` in `turn-store.ts`); a follow-up reads it again. In a chat others can see, his own designs, saved emails, SMS drafts and setups are not read at all, and GROS says so. A chat whose access cannot be read counts as shared. A new read with private rows needs the same two rules.
- An email whose schedule Klaviyo did not confirm is `not_confirmed`, never "stopped" or "not scheduled": scheduling it again could send it twice.
- Unread is said as unknown, never as zero. Sample history is never shown as his results.
- It can show up to two page buttons under a reply (the `links` block already existed). The model gives an address; `pageLinks` drops everything that is not an app page or an item a tool returned, and writes the words itself.
- Advice ("what should I send next?") and short follow-ups to real numbers ("and last month?") use the deep model. Finding a page stays on the cheap one. `GROS_DEEP_CHAT=off` still turns the deep model off.
- It replies in the owner's language; email copy stays in the brand's language.
- Prompt library: `gros-assistant` 2026-12-29.9, guide updated. An admin edit of the older version no longer applies, as with every new version.
- Contracts: `toolNames` has six more names; `decisionSchema` has `open` (default empty). Old saved answers and checkpoints still read.
- Tests: `sent-emails`, `store-reads`, `app-pages`, `worker-reader`, `model-route`, `campaign-workspace/data`.

## Known limits

- Checked with made-up AI answers, not the live model. How well it picks the right read is not proven until someone asks it with the real AI.
- Deep-model replies cost more credits than before for advice and follow-ups.
- The calendar read is as heavy as opening the Campaigns page.

## Still open (one per run, most useful first)

1. **Remember a date he says.** "We are closed 3 to 10 January". GROS says honestly it is not saved. A date can use `saveHoliday`; a closed period has no kind yet, and saving it as an event would make GROS plan an email for it. (Lasting do's and don'ts such as "never write cheap" are done by BRAND-RULES-001: GROS offers a rule, his click saves it.)
2. Done, GROS-SMART-002. **Add a discount code from chat**, with a button that uses `addDiscountCode` (owner or admin, within the maximum discount).
3. **Popups in the main chat.** "How is my popup doing?" The popup's own chat knows since GROS-SMART-006. The popup tables are closed to the worker: needs a read command (migration), like `need_popup_facts`.
4. **Credits in chat.** "How many credits do I have?" `credit_summary` is for the member only: needs a worker read (migration).
5. Done, GROS-SMART-005. **What a flow's emails say and earn**, from the kept Flows page reads, not only 90-day totals.
6. Done, GROS-SMART-003. **Earlier chats.** "What did we decide last week?" Only his own chats.
7. **Segment maker** (the flow edit chat is done by GROS-SMART-004, the popup chat by GROS-SMART-006): same treatment (advice, follow-ups, his language, honest limits). Check each prompt against real owner sentences first.
8. **Loose words in other languages** for the model choice: the rules are English only.
9. **A set of real owner questions as an evaluation** (question, which read it must use, what the answer must not say), so each prompt change can be checked with the live AI once the owner allows the cost.

## Checks for each run

- `npm ci --prefix workers/figma-proof --ignore-scripts` once per machine (CI does it too), or twelve design-worker test files cannot load.
- `features/figma-design/clone-agent-estimate.test.ts` has one test that fails in a Claude Code session: it does not set `AI_DEFAULT_PROVIDER` itself, and the session forces `fake`. Not from this task.
- A new worker read: try it on the local database with the service key and two people of one workspace, so a private draft never shows to the other.
- 29 Dec, code review before the pull request found eight problems, all fixed with tests: private drafts could reach another member through a shared chat; unconfirmed schedules called stopped; a running month not marked as partial; `learned` too long for a store with many rules; unread recipients, lists and segments shown as zero or none; page buttons from raw outside data; old calendar periods; and "no orders" when the read stopped early.
- 29 Dec, item 1: format, lint, typecheck, build passed; unit tests passed except the one above; `gros.spec.ts` and `campaigns.spec.ts` 8 of 8; the six reads tried on the local database for an owner, a staff member and another store.
- 29 Dec, after BRAND-RULES-001 and GROS-ASK-005 landed: merged `main` twice. The joined prompt is its own version. GROS no longer says a lasting do or don't is not saved (the rule offer does that), `learned` also returns the owner's own hard rules, and Brand, Do's and don'ts is in the page guide.
