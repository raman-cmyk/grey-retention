# FLOW-LIB-001: Templates is GROS's own library of flows

Status: review. Claude Code, 29 Dec 2026. Owner request: a store's designs were never meant to show on Templates; it is the library of flow templates GROS provides, which a store selects and makes its own.

## What it does

- Flows > Templates shows GROS's own example emails and texts, drawn in GROS's colors with "Your store" as the sender. No picture from a design pack or a store shows there any more.
- Every card opens a page of its own (`/journey/templates/<key>`): when the flow starts and stops, each message with its day, its job and a readable example, and "Use this template". That button is the same Build as before (`buildFlow`).
- A store that already has the flow sees "You have this flow" and a button to open it. GROS still does not build a second one, because people would get both.
- What GROS builds is unchanged: the words and design are made for the store, in its design pack. The examples are not sent to Claude.

## Owned paths

`features/journey/{templates,templates-screen,templates-read,template-samples,example-message}`, `app/(gros)/journey/templates/`, the template part of `journey.module.css`, and tests.

## Contract changes

`packPictures`, `firstPack` and `MessageThumb` are removed: only Templates used them. A new recipe step needs an example in `template-samples.ts`; a test checks it. No migration, no prompt change.

## Limits

The browser tests need local Supabase, so they run in CI. Pictures were taken in demo mode with sample flows.
