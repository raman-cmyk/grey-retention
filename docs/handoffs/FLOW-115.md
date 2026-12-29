# FLOW-115 — Texts (SMS) in flows

Date: 2026-12-29

- Status: review
- Branch/worktree: `claude/flow-115-texts-179852168515709`, from `main` at `be3df4ef`
- Owned paths: `features/journey/**`, `features/client-design/{engine,mcp,skill,store}.ts`, `features/admin-console/{agents,prompt-guides}.ts`, `lib/providers/klaviyo/journey-flow.ts`, the migration and tests below
- Delivered: a second template with texts for seven flows. Welcome (email now, text 10 min, email day 2, text day 5), Left checkout (text 30 min, email 3 hours, email day 1), Left a cart (email 1 hour, text 4 hours, email day 1), Next order (email day 30, text day 33, email day 37), Subscription started (email day 1 and 5, text day 27), Payment failed (email now, text day 1, email day 3, text day 5), Win back (email day 90 and 97, text day 104). The owner's Claude writes each text through its own short job, the flow page shows it as a phone does, change by chat and Undo work on it, and Save puts it in the Klaviyo draft flow. Settings has a Smart Sending switch for texts beside the one for emails.
- Who gets a text: only people who agreed to texts in Klaviyo (`channel: sms`), with Klaviyo's quiet hours on, its Smart Sending as the owner set it, the store's name in front and the opt out line behind. An email in the same flow still asks for agreement to emails, so a person gets only the kind they agreed to.
- Changed after three reviews (code, Klaviyo, database): a text may use the approved facts it was given; a store can say what it sells even when that is also a product's name; more wording for discounts, deadlines and scarcity is refused; cart and checkout texts are written so that they are still fine to read after an order; a short Klaviyo failure no longer reads as "texts are not set up"; Turn on names the texts when the owner added an open one in Klaviyo; Build waits when the database does not know texts yet.
- Differences from the design, on purpose: Left checkout has one text, not two (US carriers allow one text per checkout a person left, within 48 hours). Next order and Subscription started keep the days their emails already had. One flow of a kind per store: with texts or with emails only.
- Changed contracts: see below. New prompt `client-claude-flow-text`, registered in the admin library with its guide.
- Migrations: `20261231020000_journey_flow_texts.sql` (renumber at merge if main has moved).
- Tests: `text-step`, `step`, `save`, `sending`, `built`, `packs`, `changes` tests; `features/client-design/text-job.test.ts`; `lib/providers/klaviyo/journey-flow.test.ts`; `supabase/tests/journey_texts.test.sql`; browser test in `tests/e2e/journey.spec.ts`.
- Known issues: nothing ran by a real Claude or against a real Klaviyo account. To be proved there first: that Klaviyo takes a `send-sms` action with this consent filter in one request, a wait of hours and minutes, and the event's own link inside a text with shortened links. **Do not turn on a flow with texts for a real store before quiet hours are tried (plan, "Must be proved first" 11):** a text due at night may wait until the morning, delay the messages after it, and go to someone who ordered in the meantime. The preview's opt out line is an example: the real one comes from the store's Klaviyo. A Claude that connected GROS before this change has to reconnect to see `submit_text`. A text cannot be added to a flow that is already built: delete it and build the other version. The subscription link in a Payment failed text goes to the store, because GROS does not know where a reader manages it.
- Next consumer: changing the timing by chat, and adding or removing a message.

## Changed contracts

`readSmsReadiness` (also used by the campaign SMS export) returns `failure` when Klaviyo itself did not answer, and counts an active sender that is not toll-free as ready when Klaviyo says its registration is null. That comes from Klaviyo's published API, not from a real account. The rounded corner of a text's bubble also shows on the page of a flow the store already has.

`journey_flow_messages` has `channel` (`email` or `text`) and `wait_minutes`. `begin_journey_flow` takes an optional `channel` and `waitMinutes` per step and needs at least one email; every design task of a flow with texts has `texts: true` and `waitMinutes` in its `journeyFlow` checkpoint. `journey_flows_built` returns `channel`, `wait_minutes` and `text`. `client_design_submit_text` is a new service-only command that saves the words of a text job. `journey_settings.text_smart_sending` and `set_journey_text_smart_sending` are the texts switch; `journeySettings` returns both.

`messagesOf(kind, texts)` in `recipes.ts` is the one list of what a flow sends; `recipes[kind].steps` stays the list of its emails. `isTextStep(step)` tells a text job from an email job. `journeyFlowBody` takes `texts` and `textSmartSending`; without them its output is unchanged. `onlyWhoAgreed` now also needs every text to ask who agreed to texts, so Turn on refuses a flow with an open text.

The GROS connector (1.7.0) has a new tool `submit_text`. Every design tool refuses a text job, and `submit_text` refuses an email job.
