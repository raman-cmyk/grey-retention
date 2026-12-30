# GROS-SMART-006: the popup's chat knows how the popup is doing

- **Status:** built on top of GROS-SMART-005 (local, after GROS-SMART-001's pull request), not in a pull request yet
- **Task:** a live popup says "It is live. Ask me about it", but its chat had only the draft. "Is it working?", "why does nobody sign up?", "what did you test?", "what do people answer?" got a guess.
- **Owned paths:** `features/popups/chat-facts.ts`

## How it works

- Each message in the popup's chat now also gets what the popup's page shows: on or off, how many saw it and signed up with the period, emails that are not in Klaviyo yet, what visitors answered, what GROS tests and tested, and what needs the owner.
- When something needs the owner (for example "stopped showing" or "your code ended"), GROS says that first.
- With fewer than 100 visitors GROS gives the number and says it is too early to judge.
- For Turn off, Go live, Save, Duplicate and the like GROS names the button. It does not say it did it.

## Who can read what

- Only the owner and admins can use this chat (unchanged). Everything is read with their own client, so the row rules decide, and each read names the workspace.
- Only counts are given to the AI. No visitor, no email address.

## Contract changes

- `popupNumbers` in `features/popups/page-model.ts` replaces the private `popupStats` and also says who counted: Klaviyo (last 30 days) or GROS (all time). The page shows the same numbers as before.
- Prompt library: `popup-editor` 2026-12-30.1, guide updated. "Try another version" and the display recommendation keep their own prompts and get no results. No migration.

## Checks

- Unit tests for each state (live, draft, few visitors, unknown numbers, a slow answer) and that the two recommendation buttons get no results.
- `popups.spec.ts` could not finish on the local machine: its database misses the "Nine-card reveal" style. "POP-002" fails there in the same way without this change. The run on GitHub has to show it.

## Limits

- Not tried with the live AI.
- Answers, tests and warnings that cannot be read look the same as none. GROS is told that missing means unknown.
- Numbers per phone or computer, per page or per day do not exist here.
- The reads wait at most 5 seconds; what comes later is unknown for that message.

## Next

- Ask GROS (the main chat) still knows nothing about popups. The popup tables are closed to the worker, so it needs a migration with a service-only read.
