# FLOW-ICONS-001: email icons in place of design pictures on "Not built yet"

Status: review. Claude Code, 29 Dec 2026. Owner request: "Why is it showing designs, just show email iconography", because the designs shown are not the emails GROS would make.

## What it does

- A flow that is not built is a row like the built ones: a white icon tile, its name and when it starts, a mail icon for each email GROS would send with the count, and Build it (or Connect).
- No design pictures on the Journey tab. The Templates and Design pack tabs keep theirs.

## Owned paths

`features/journey/{journey-screen,parts,pack-store,templates-screen}`, `journey.module.css`, `app/(gros)/journey/page.tsx` and tests.

## Contract changes

`Row` takes a `note`. `flowLook` and `FlowLook` (FLOW-LOOK-001) are removed: the page no longer reads the design pack. No migration, no prompt change.
