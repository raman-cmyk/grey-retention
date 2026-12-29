# FLOW-ARROW-001: an arrow in place of "See flow"

Status: review. Claude Code, 29 Dec 2026. Owner request: "The see flows can rather be a arrow only".

## What it does

- On the Journey and Live flows tabs, a row that opens a flow ends in a round arrow (`FlowArrow` in `parts.tsx`). "Open" on a flow GROS built became the same arrow, since it does the same thing.
- Screen readers hear "See flow" and the flow's name.
- Buttons that do something else keep their words: Build it, Connect, See template, and the buttons on Templates.

## Owned paths

`features/journey/{parts,journey-screen,live-screen}.tsx`, `journey.module.css` and tests. No migration, no prompt change, no contract change.
