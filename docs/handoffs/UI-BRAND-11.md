# UI-BRAND-11: hide a photo from emails and popups

Status: review. Claude Code, 29 Dec 2026. From the approved Brand design (page "Brand" in the design file).

## What it does

On Brand, Photos the owner clicks **Hide** under a lifestyle or customer photo. No new email or popup uses it. The photo stays on the page, faded and marked "Hidden", with **Show again**. Staff and admins see the mark and no buttons.

A product's own picture has no Hide button: he hides the product on Brand, Products (UI-BRAND-9). His own uploads are removed on the uploads page, as before.

## How

- Migration `20261231010000_hidden_photos.sql`: table `brand_hidden_photos` (tenant, photo key, address), members read, no direct writes; owner-only command `set_photo_hidden(t, key, photo_url, hide)`, at most 500 per workspace.
- The key is `photoKey` (the same picture at another size is one photo), so a new read of the website does not bring a hidden photo back.
- `features/onboarding/site/hidden-photos.ts` reads the keys. Two places leave hidden photos out:
  - `readPhotoLibrary` (popups, cut-out jobs, the design job's photo list). A failed read throws, as its other reads do.
  - `ownStoreSource` (the store every email is built from): the lifestyle hero photos and customer photos. When the owner's choices cannot be read, no site or customer photo is used at all, and the log says so.
- Brand page: `known-read.ts` marks hidden photos; `screen.tsx` shows the button (`photo-buttons.tsx`, `photo-actions.ts`).

## Owned paths

`features/brand-profile/{photo-actions,photo-buttons}.*`, `features/onboarding/site/hidden-photos.ts`, the migration and `supabase/tests/hidden_photos.test.sql`. Narrow edits in `features/onboarding/{photo-library,store-source}.ts` and `features/brand-profile/{known,known-read,parts,screen}.*`.

## Contract changes

- `KnownImage.hidden?: boolean`.
- `readPhotoLibrary` reads one more table (`brand_hidden_photos`).
- Generated database types were not regenerated (they are stale on main); the new table and command are read through an untyped client.

## Limits

- An email or popup already made keeps its photos.
- The founder photo and the catalog's product pictures cannot be hidden here.
- No real-browser journey clicks Hide against a real database; unit tests cover the button, the action and both readers, pgTAP covers the command and the row rules.
