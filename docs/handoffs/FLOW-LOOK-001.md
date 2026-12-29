# FLOW-LOOK-001: Flows with more character, and Build it

Status: review. Claude Code, 29 Dec 2026. Owner request: the gray rows of FLOW-116 are "way too bland", and flows that are not built should be mentioned with "build it", not "see template".

## What it does

- Every flow has its own icon (`slot-icons.ts`), on a lime tile while it is on and a white one while it is off. The columns stay fixed. What a flow sends shows as joined marks with the count under them.
- The flows a group does not have stand apart under "Not built yet": the emails GROS would make, in the store's design pack, and **Build it**. "See template" is gone from the Journey tab. A flow whose signal never reached Klaviyo says so and keeps Connect.
- **Build it is on unless `JOURNEY_BUILD=off`.** Before, it needed `JOURNEY_BUILD=on`, which is why the live app showed "See template". Build makes the flow in GROS and design tasks for the owner's own Claude. The click writes nothing to Klaviyo and runs no paid AI. While designing, the owner's Claude may ask GROS for a background or product picture; that uses paid Gemini within its budget, only for workspaces enabled for it, as with campaign designs.
- Staff read that the workspace owner can build it.

## Owned paths

`features/journey/{journey-screen,live-screen,live,parts,visitors,templates-screen,pack-store,slot-icons,built}`, `journey.module.css`, `app/(gros)/journey/page.tsx` and tests.

## Contract changes

`Row` needs an `icon`. `LiveRow` has `slot`. `flowLook` (`pack-store.ts`) reads the look of flows that are not built. `TemplateStrip` moved out of `TemplatesScreen`. No migration, no prompt change.

## Limits

- Save in Klaviyo and Turn on keep their own switches (`JOURNEY_SAVE`, `JOURNEY_TURN_ON`), off by default.
- While some flows could not be read, the part is called "Not found yet" and has no Build it, because the store may already have them.

## Next consumer

The missing-flow rule (`missing.ts`, branch `claude/project-thread-ibjwdo`) adds "You're missing this flow" as the note in `EmptySlot`.
