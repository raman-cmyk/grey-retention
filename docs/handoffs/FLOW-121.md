# FLOW-121 — Add a message to a flow by chat

Date: 2026-12-29

- Status: review
- Branch: `claude/flow-120-add-message-<time>`, from `main` at `d23c1df8`, with `main` at `4f2906f9` merged in (first numbered FLOW-120; another task has that number)
- Owned paths: `features/journey/**`, the `client-claude-flow-*` and `flow-talk` entries in `features/admin-console/prompt-guides.ts`, the migration and tests below
- Owner request: "Add a message by chat".
- Delivered: in the chat beside a flow GROS built, the owner writes "add a text after 3 days" or "add an email after 5 days about how we make it". GROS puts the message in the flow at once, where its time puts it, and makes a task for the owner's Claude. The chat says what was added, links to it and has Undo. One new idea to click: "Add an email after …", with a time that really fits.
- How GROS understands it: fixed sentences in `ask-time.ts`, no AI and no cost. A new message always needs its time, because "add a text under the photo" is about the open email. Without a time, or with "a message" or "two emails", GROS changes nothing and shows a sentence that works. What it is about stays in the owner's own words and letters. When a sentence can mean two things, GROS asks and changes nothing: two requests in one message, two times, "2 days after that", a text "about free returns after 30 days". Without "a", "send second email after 3 days" still moves the second email.
- Rules (`timesProblem`, asked again at Save): those of FLOW-118, and six messages at most, and only one text about a cart or checkout (US carriers). Undo is always done; when the flow then breaks a rule, GROS says so at once, and Save refuses it. A first text also needs text messaging set up in Klaviyo, as Build does.
- What Claude is told: `flow_step` and `text_step` get `owner_wish` (the owner's words, or null) and `other_messages` (what the rest of the flow is about, so nothing comes twice). A wish never allows a discount, a date or an unapproved claim. An added email of a flow about the brand may show up to three products.
- Prompts: `client-claude-flow-email`, `client-claude-flow-text` and `flow-talk` have new versions and guides. No new key.
- Migrations: `20261231100000_journey_flow_added.sql` (renumber at merge if main has moved).
- Tests: `added.test.ts`, `changes` and `built` tests, `supabase/tests/journey_flow_added.test.sql`, the texts journey in `tests/e2e/journey.spec.ts`.
- Known issues: only English sentences are understood. A flow that is in Klaviyo cannot be changed here. Nothing ran against a real Klaviyo account or a real Claude. Earlier lines in the chat keep the name a message had then ("Email 2"), also when another one was added before it.
- Next consumer: changing a flow that is already in Klaviyo.

## Changed contracts

`journey_flow_messages.position` is now only a message's number (1 to 30). The order is the time it is sent: `journey_flows_built`, `seen` and `messageName` go by that. For a flow without added messages that is the order it always had. `added` and `about` are new columns. `add_journey_flow_message` is the new owner command; `undo_journey_flow_change` takes it back, and the message keeps its row. `claim_journey_flow_save` now locks the flow first, so a message added in the same moment as Save is counted.

`journey_flow_changes.what` can be `add`; then `from_minutes` is null.

In a flow with an added message the `journeyFlow` checkpoint also has `nth` (place among all messages), `own` (place among the emails or the texts), `beside` (what other added messages are about) and, on the added one, `added`. `recipeStep`, `isTextStep` and `timeChanged` read it.

`builtHref` moved from `built-screen.tsx` to `message-link.ts`.

With FLOW-DESIGN-001: an added email is designed in the pack the flow is kept in, from a pack email no planned one uses first. `other_emails` in `get_job` says before or after by the time each email goes out, not by its number.
