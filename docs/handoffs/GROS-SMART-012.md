# GROS-SMART-012: every GROS chat thinks

Status: ready for review.

Owned paths: `features/ai/chat.ts`, `features/ai/chat-rules.ts`, `features/gros/worker.ts`,
the HOW TO THINK and "Send an email chat" parts of `features/gros/agent.ts`, the
model call of the other chats. Plan my month is another task.

## Why

The owner, 30 Dec 2026: every GROS must be "super duper smart". Reading the real
runs of that day (read only) showed:

- Some replies in Send an email failed. Claude answered with something that was
  not readable JSON, and the Gemini backup refused the answer schema every time
  (http 400, the schema is too large for its strict setting).
- Claude ran with thinking off (`between_tools`, effort low).
- A list of words decided if a message got Claude or the cheapest model.
- The built flow, live flow, popup, segment and Approve-step chats always used
  the cheapest model, most of them without thinking.
- The prompt told GROS not to look things up in Send an email, so it asked.

## What changed

- `chatAi` is the one way a chat calls AI: Claude Sonnet 5.6 (thinking always
  on), one more try with what was wrong, then the cheap model. It replaces
  `features/gros/model-route.ts`. Used by Ask GROS, Send an email, Launch a
  sequence, Plan my month, the built flow chat, the live flow chat, the popup
  chat, the segment box, and the Approve step (revision, one line, pictures).
- The instructions are cached at Claude for five minutes (`cacheSystem`).
- The backup gets a large schema in its instructions (`schemaInPrompt`).
- `chatRules` is shared by the chats. In Send an email GROS may now read the
  store, "you decide" is an answer, and "no more questions" ends the questions.
- The `shopify` tool also gives a product's own description.

## Contracts

- `AiProviderRequest.cacheSystem`, `AiProviderRequest.schemaInPrompt`.
- `runAi` dependency `claudeChat`; the third argument of `aiSetup` is
  `'design' | 'preparation' | 'chat'`. Design steps keep their models.
- When Claude does not fit the allowance, the cheap model is tried; the ledger
  still checks that call.
- Prompts: `gros-assistant` 2026-12-30.10, `flow-talk` 2026-12-30.1,
  `live-flow-edit`, `reference-draft-revision` and `reference-picture-swap`
  2026-12-30.2, `popup-editor` 2026-12-30.3. An admin edit of an older version
  no longer applies.
- No migration. `GROS_DEEP_CHAT=off` still puts every chat on the cheap model.

## Cost (estimate from list prices, not measured)

- Main chat: about $0.05 to $0.09 for a first message, about $0.02 to $0.05 for the next within five
  minutes; a message that reads the store takes two or more steps. It was about
  $0.05 on Claude and $0.003 on the cheap model.

## Limits

- Not tried with the live AI: this environment has none. Check `agent_runs`
  after the deploy.
- Answers take longer, because GROS thinks first. A turn still gets four worker
  runs of 100 seconds: if single steps take more than about 35 seconds, a deep
  investigation can stop after four steps. Check the real times after deploy.
