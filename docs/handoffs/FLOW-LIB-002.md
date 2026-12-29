# FLOW-LIB-002: search and a left menu on Templates

Status: review. Claude Code, 29 Dec 2026. Owner request: a search at the top right, and All, Welcome, Browse, Cart and the rest as a left sidebar, because there were too many pills.

## What it does

- The kinds of flow are a plain list on the left that stays in view while the cards scroll. On a narrow window it sits above the cards.
- "Search templates" is at the right of the Flows tabs. It looks in the name, the kind and the words of each example, through every kind at once, and answers while typing.
- Choosing a kind no longer loads the page again: all cards are already there. `?kind=` links and the browser's Back button work as before.

## Owned paths

`features/journey/{templates-browser,template-groups,templates-screen,templates}`, `app/(gros)/journey/templates/page.tsx`, the library part of `journey.module.css`, and tests.

## Contract changes

`templateGroups` and `isTemplateGroup` moved to `template-groups.ts`, so the browser does not load the recipes. No migration, no prompt change.
