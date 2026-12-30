# UI-BRAND-12: search, tone sliders, website colors, undo, your own angle

Status: review. Claude Code, 30 Dec 2026. The owner asked which of these five were missing on Brand and to build the missing ones. All five were missing.

## What it does

- **Search and filters.** Products: All, Pushed first, Hidden, Sold out. Photos: All, Yours, Product, Lifestyle, Customer, Cut-outs, Hidden. Search finds every typed word in any order, accents or not. A filter with nothing in it is left out.
- **Tone sliders** on Voice: Casual to Formal, Calm to Loud, Cool to Warm, five steps each. One click saves; the picked step again takes it back. The writers of new emails and GROS chat get the words ("very casual, warm") and the rule that they win over the writing style.
- **Website colors to confirm** on Look: the site read keeps the five strongest colors it finds. He clicks one: it becomes the main color and the rest are saved behind it. No email uses a found color before that. "What GROS needs" says how many were found.
- **Undo** on Voice, About, Look (logo, colors, fonts) and Angles: puts back what his latest change replaced. Kept 30 days, gone once that part changes another way.
- **Add your own angle**: a form that is closed until asked for. The angle is approved at once and says "Added by the owner.". The same word checks and the limit of six apply.

Products and photos already have the opposite button (Show again, Undo first), so they get no extra Undo.

## How

- Migration `20261231235810_brand_page_tools.sql`: `brand_tone` + `set_brand_tone`; `brand_site_colors` + `record_site_colors` (the site read's own job only); `brand_changes` with `undoable_brand_changes` and `undo_brand_change`; `add_own_angle`. The six commands that change Brand keep their names and arguments: each is now a thin wrapper that notes what was there before and calls the old body, moved to `private.write_brand_*`.
- `features/brand-tone`, `features/brand-undo`, `features/onboarding/site/colors.ts`, `features/brand-look/site-colors.ts`, `features/brand-profile/{browse,filter-bar,product-browser,photo-browser}`, `features/angles/add-own.tsx`.
- The sliders have their own table and their own field for the writers. They never touch `brand_profiles.voice`, which holds the writing style.

## Contract changes

- `Store.tone` and the letter brief's `tone` (words, optional). `letterWriterVersion` is now `2026-12-30.1`. No new prompt: the existing entries in the prompt library cover both writers.
- `Known.siteColors`, `Known.mainColor`; `colors.found` in the needs facts; `brand_angles.found_in` also takes `owner`.
- Generated database types were not regenerated (stale on main); the new tables and commands are read through an untyped client.

## Limits

- An existing brand sees website colors after its next weekly website read or after "Check now".
- Undo of a website address does not bring back a font choice that the new address had cleared.
- Popups do not read the tone sliders. Emails already made do not change.
- Not tried with a live AI or a real website: how well the found colors and the tone fit a real store is unknown.
