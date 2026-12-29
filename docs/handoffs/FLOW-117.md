# FLOW-117: know Loop's subscription events, and say why one is missing

Status: review. Claude Code, 29 Dec 2026. Owner question: Setup says "4 signals are missing" for subscriptions while Klaviyo and Loop are connected.

## Why it said so

- GROS looks at the event names in the store's Klaviyo. Klaviyo lists an event only after the first one arrived, so a connected app with no event yet looks the same as no app.
- GROS did not know Loop's names for the next box (`loop_upcoming_order`, before `loop_order_upcoming`) and for a failed payment (`loop_billing_attempt_failed`, before `loop_payment_attempt_failed`). Those showed as missing even when they arrived. It did know Loop's started, skipped, paused and cancelled.

## What changed

- Those names are read, and `loop_subscription_reactivated` / `resumed` take a person out of the Cancelled flow.
- For a missing subscription signal, the steps and the answer of Check now send the owner to the subscription app and its sample events, not to Klaviyo's Integrations page.

## Owned paths

`features/journey/{map,actions,recipes-more}.ts`, `setup-screen.tsx`, `journey.test.tsx`. No migration, no prompt change, no contract change.

## Limits

- Loop's names come from its public help page (help.loopwork.co, Klaviyo), not from an account.
- `loop_billing_attempt_failed` is a payment that failed for good. Loop's events for a failure it will try again are not used.
