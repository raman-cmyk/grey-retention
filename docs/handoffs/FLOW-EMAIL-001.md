# FLOW-EMAIL-001: A live flow shows the design of its emails

Status: review. Claude Code, 29 Dec 2026. Owner request: an opened live flow said "Klaviyo did not give us this design." Find why and make sure it does not happen again.

## Cause

- The design was asked for once, by the template number in the flow. Any failure (no answer, a refusal, a template replaced since the flow was read up to ten minutes before, no template number) ended in the same sentence, was never asked again, and was not logged. So which one it was in the owner's store cannot be told afterwards.

## What it does now

- A read that fails for a moment is asked again, up to three times within a time limit.
- When the template is gone, unknown or refused, GROS asks Klaviyo for the template the message has now (`GET /api/flow-messages/{id}/template`, read only, same `templates:read` scope).
- What is left says its real reason: no design yet, still empty, plain text, key cannot read templates, key no longer works, busy, no answer, or refused. Busy and no answer have **Try again**. After 25 seconds it stops waiting and says so.
- When a way to read it finally fails, GROS writes `journey.design_read_failed` to the server log, with the kind, status and address (no content, no key).

## Owned paths

`features/journey/email-design.ts` and its test, `EmailDesign` in `features/journey/flow-screen.tsx`, `readFlowEmailBody` in `lib/providers/klaviyo/history.ts`.

## Contract changes

`emailDesign` and `Design` moved out of `features/journey/read.ts`. A message `FlowAction` has an optional `messageId`. No migration, no prompt change.

## Limits

- Klaviyo being down for longer still shows no design, with Try again.
- Tested with recorded answers, not with the owner's own Klaviyo account.
