# FLOW-116: calm, even rows on Flows

Status: review. Claude Code, 29 Dec 2026. Owner request: the live flows are too green, hard to see and uneven, and "Other flows in Klaviyo" on the Journey tab repeats Live flows.

## What it does

- Journey tab: every flow row is the same light gray. Name, status, what it sends and the button each have a fixed column, so they line up from row to row. Live is a dark dot and the word, no longer a pill after the name. "6 emails" is one icon and the count, not six icons. Buttons have one width.
- The small line is the flow's own Klaviyo name, without "Yours in Klaviyo".
- "Other flows in Klaviyo" is gone from the Journey tab.
- Live flows tab: same gray rows, numbers in fixed columns, no Live mark (every row there is live), and the totals sit on a white card instead of a lime one.
- The popups on the Visitors step use the same rows.

## Owned paths

`features/journey/{journey-screen,live-screen,parts,visitors}.tsx`, `journey.module.css` and their tests, `tests/e2e/journey.spec.ts`.

## Contract changes

`Row` (`parts.tsx`) takes `status` in place of `on` and `mark`. No migration, no prompt change.

## Limits

- A flow GROS cannot place on the journey and that is off or manual in Klaviyo is no longer listed anywhere in GROS. When live, it is on Live flows.
- When a flow could not be read, the Journey tab still says that some may be missing, without its name.
