# Popup studio and Klaviyo delivery

Owner request, 9 December 2026 (POP-STUDIO-002): redesign the popup editor around the preview and a conversation; expose the teaser and investigate faithful Klaviyo publication.

## Editor

- A single name/action bar. No duplicate visible page title.
- Preview at left, contextual Ask GROS at right. Teaser, Design (for reveal templates), Questions, Sign-up and Success are directly selectable. Desktop/mobile controls remain available.
- Settings changes the selected step. Display holds page/device/timing rules and the existing advanced brand/consent controls.
- Teaser text, position, pill/rectangle shape, dismissal and before/after behavior persist in popup content. Defaults preserve old popups. The storefront loader and native export consume these settings.
- AI returns a validated patch to the local draft. The owner can inspect, undo and save. Chat cannot publish, alter the list/origins/consent/offer or invent an asset URL. Brand memory, prompt versions, run logging and budget metering use the existing agent runtime. The popup editor prompt is in the admin prompt registry.
- Publication has a review dialog with concrete missing setup and design differences. Sample lists are rejected on the server.

## What “exact” requires

The GROS storefront embed uses the same compiled document and reviewed runtime as the preview. This is the route for preserving the custom layout and supported interactions. It sends subscriptions to Klaviyo through the existing server adapter, but the popup itself is hosted by GROS, not as an editable native Klaviyo form. Do not install both renderers for the same popup on the same pages.

A native Klaviyo form is a conversion to Klaviyo's supported blocks, not arbitrary HTML/CSS/JavaScript import. The existing export sanitizes custom HTML, uses native fields/buttons/questions and shows a coupon on success. A custom card-reveal interaction is not reproduced by this exporter. Native controls and step geometry can differ. Brand font loading and mobile layout require a check in the actual Klaviyo-rendered form; passing compiler/unit tests does not prove pixel parity.

| Requirement               | Native Klaviyo form                                         | GROS embed                                            |
| ------------------------- | ----------------------------------------------------------- | ----------------------------------------------------- |
| Customer destination      | Real list in the connected account                          | Same real list through the subscription adapter       |
| Form display              | Klaviyo onsite JavaScript must be installed                 | GROS embed script must be installed                   |
| Permissions               | Forms read/write; list read for validation                  | Existing subscription-write permission and connection |
| Uploaded layout           | Sanitized custom HTML plus native controls                  | Same compiled document as the GROS preview            |
| Custom reveal interaction | Not supported by the current native exporter                | Reviewed reveal runtime                               |
| Teaser                    | Exported with timing/position/style/dismissal               | Loader honors timing/position/style/dismissal         |
| Submission cooldown       | Current exporter uses Klaviyo's shared close/submit timeout | Separate close and submission periods                 |
| Successful publish        | Publish job then Get Form confirms status                   | Published GROS payload plus verified store install    |

## Safe native update path

1. Validate selected active offer, privacy/consent, website origins and actual list.
2. Create new forms in draft. For an existing form, GET its complete definition, preserve live versions and version IDs, and replace only the one draft. Refuse A/B tests or a live-only definition rather than silently overwriting or creating a duplicate.
3. Submit the publish job and read back the form status before reporting live. Keep a newly created form ID even if publishing subsequently fails, so a retry can reuse it. Unknown create outcomes still require reconciliation; do not claim exactly-once creation after a network timeout.
4. Check the actual store on desktop and mobile: teaser/open/close, questions and properties, consent, real-list destination, success/coupon and targeting exclusions.

No real popup or subscription is published as part of this editor change. Native visual parity and a real visitor submission are separate live acceptance checks.

## Primary references

- [Klaviyo form teasers](https://help.klaviyo.com/hc/en-us/articles/4411540984859)
- [Targeting and behavior](https://help.klaviyo.com/hc/en-us/articles/4413544555547)
- [Forms API overview](https://developers.klaviyo.com/en/reference/forms)
- [Create Form, revision 2026-10-15](https://developers.klaviyo.com/en/reference/create_form)
- [Official OpenAPI schema](https://raw.githubusercontent.com/klaviyo/openapi/2026-10-15/openapi/stable/apis/create_form.json)

## 10 December 2026 — Live thumbnail correction

POP-STUDIO-004 live retry (10 Dec): the owner requested Retry. Reconnected Chrome confirmed the deployed editor, immediate photo picker and actual image replacement, manual-rule disclosure, automatic-rule hiding, optimization scope controls, and optional teaser controls. Tests were performed in a disposable tab without saving or publishing the owner's popup. Found a real visual defect: wide brand-popup cards gave the iframe a short viewport and clipped the lower design. Follow-up keeps a minimum 900×900 desktop viewport, fits it within both card dimensions and fills the complete card canvas; original template reference thumbnails retain their existing sizing. No source content, publishing, provider, AI or schema change. Verification and release follow.

POP-STUDIO-004 thumbnail follow-up verification: 15 focused preview/gallery/editor checks, changed-module TypeScript, scoped lint and formatting pass. The new width cases require a complete desktop viewport at narrow, standard and wide card sizes while retaining the sandbox. The owner's existing push/deploy authorization and Retry instruction cover this correction. Hosted checks and live visual verification follow.

### 2026-12-10 — BRAND-IMAGES-DRIVE — Import images from Drive on Brand Images

- Owner requested adding more images by pasting a Drive folder link. Added the same Add images dialog on Brand Images and Brand assets, with Google Drive and bulk upload. Drive previews PNG/JPEG/WebP files including subfolders, allows selection, imports two originals per request with real progress, detects tenant-scoped content duplicates, preserves successful files during partial failure and lets remaining files retry. Link access is required; private account OAuth and continuous sync are not implemented or claimed.
- Originals use the existing private, content-addressed asset intake and per-file import records. The member's RLS client reads real uploads and signs gallery URLs; they now appear in Your images on the Brand page. Existing member upload rights and owner-only classification/brand corrections are preserved. Downloaded Drive originals use the existing upload source, never the synthetic Drive fixture. No migration, new dependency, prompt, paid AI call or provider credential is required.
- Provider boundary: typed PublicDrive with injected ImageFetcher in tests. The live adapter uses fixed Google endpoints, validates folder/file identifiers, pins public DNS, checks every redirect host, enforces HTTPS/443 and caps bytes/time. Folder traversal is bounded to 20 folders, four levels, 100 images and a 20-second deadline; failed subfolders and incomplete previews are explicit. Public metadata has a bounded one-minute cache to avoid re-crawling a folder tree per batch. Server actions authenticate first, resolve file membership/filenames from the server-side listing and check tenant import access before downloads; bytes pass the existing raster validation before storage.
- Verification: 81 focused asset/Brand tests passed, including authorization, substituted file rejection, raster validation, deduplication, partial failures, retries, selection, subfolder traversal/cycles/limits and private gallery signing. TypeScript, touched-file ESLint, formatting and whitespace checks passed. Added a browser journey for invalid Drive links, direct bulk upload, gallery visibility and persistence after reload. The full production webpack build passed, including TypeScript, static-page generation and build tracing.
- Live test: inspected the current brand's actual asset folder in the owner's Chrome and confirmed a mix of images and nested folders. Chrome disconnected before link-access verification. No sharing changes or real image import were performed. Browser E2E and a live folder import are not claimed.
- Publication: automatic approval review rejected creating the GitHub tree because the current request did not explicitly authorize publication to the public repository. No branch, commit or PR was published. The completed source is retained on the local review branch. Next: explicit owner approval to publish, hosted CI/browser checks, real folder verification, and owner-authorized production deployment.

BRAND-IMAGES-DRIVE release authorization: the owner explicitly instructed “Deploy” for the completed image-import change, authorizing publication of its code and documentation to raman-cmyk/grey-retention and deployment to live GROS after checks pass. Integrated the current main branch while preserving all other releases. Hosted verification and production checks follow.

The retry handoff is kept in this feature document so the release payload remains bounded. The shared build ledger exceeds 2 MB and its transfer stalled twice; its existing task history is preserved unchanged.

## 10 December 2026 — POP-STUDIO-005 — Popup cleanup and complete controls

Owner authorized orchestration, implementation, QA and release, continuing the existing push/deploy request. Independent agents own privacy intake, success-code behavior, question progress and QA; root owns editor integration and release.

- Teaser visibility is directly reachable above the preview even when its visitor step is disabled. Display retains No teaser and its timing settings. Explicit chat commands toggle teaser/code visibility locally with Undo and no AI call. Step navigation leaves the selected editing panel unchanged.
- Optional `success.showCode` defaults to true when absent. Hiding it removes code/coupon surfaces from previews, storefront messages, public signup responses (including duplicates), and native Klaviyo export. Neutral generated signup/success copy is shared with the editing fields; owner-written copy stays intact. Offers remain approved and server-validated.
- Status sits under the name, distinguishes Unsaved changes from saved Unpublished changes, and retains the true provider state. Removed the preview metrics/display footer; Actions replaces the typographic ellipsis. Publish blockers open and focus their controls. Duplicate saves the current draft before copying. Style reset preserves unsaved behavior, questions, offers and owner privacy. Reload warns about unsaved edits.
- Questions use a current-question label and accessible slim progress instead of the bundled decorative dots. Back cancels pending transitions and preserves selections. Exact legacy-fragment suppression applies only to branded question flows, including native export; original uploaded source and custom layouts stay intact. Older saved popups render their pinned template versions after library updates.
- Onboarding captures actual visible same-brand HTTPS privacy anchors without an extra fetch/model. `brand_privacy_links` and worker-only `record_site_privacy` retain tenant, domain and lease boundaries. Existing stores may reuse an approved delivery footer or captured policy evidence. Untouched blank editable revisions receive an unsaved prefill; owner-cleared/edited links and archived/view-only content are preserved. No guessed policy routes or automatic live popup updates.
- Migration: `20261209231320_site_privacy_policy.sql`; 30 pgTAP assertions. Repository Database workflow validates a fresh stack but does not apply production migrations; release applies this additive migration separately after checks. Generated database types remain untouched; new storage uses a narrow typed boundary.
- Verification so far: 498 integrated popup/site tests pass, changed-module TypeScript and lint pass, hosted full TypeScript passes, and hosted Database migration/pgTAP checks pass. Production privacy storage is applied with RLS enabled and worker-only write execution verified. Supabase assigned migration version 20261209231320; the repository filename matches its recorded version without changing production migration history. Final full CI and desktop/mobile visual acceptance follow. No paid inference, real signup or live form publication is part of QA.

This bounded feature handoff and the Project to-dos pointer carry the release record; the existing oversized shared ledger and its history remain preserved.

### POP-STUDIO-005 production acceptance and existing-store follow-up

PR #797 is merged and deployed (c8a4b90). Hosted verification passed: 6,493 app tests, 5,608 database assertions and 179 browser journeys, plus formatting, lint, full TypeScript and production build. Production health returned live. Chrome acceptance in a disposable tab confirmed teaser removal, code hiding with neutral thank-you copy, desktop/phone preview sizing, manual rule disclosure, deterministic chat restoration with Undo, Actions/status placement, removed footer and publication-blocker focus. No live popup or subscription was published; the owner's original unsaved tab was preserved.

That live check also confirmed the older HeavenTallow onboarding record has no retained policy source. A narrow follow-up looks up the actual homepage only when saved sources cannot supply a link. It shares the existing HTTPS/host/DNS/redirect/MIME/size guards, has a short deadline, caches only the public derived URL or absence, coalesces concurrent reads, and uses no model, job, migration or database write. It leaves existing owner policy edits and live popup content untouched. Follow-up checks and release follow.

### 10 December 2026 — POP-STUDIO-006 — Chrome retry and popup QA

Owner requested a Chrome retry, automatic privacy-link proof and another complete popup QA round. Chrome verified the current store’s actual policy link appears without typing, is included in a newly generated branded draft, and survives Save/reload. Library reference preview, reveal interaction, invalid-email validation, preview-only success, manual timing save/reload, automatic rule hiding, teaser/code persistence, image replacement, questions/Back and publish review were exercised. Live publishing remains blocked while the workspace offers sample lists; no live form, visitor subscription or paid model call was made.

QA found and fixes: (1) iframe readiness could precede the passive listener, leaving visitor tabs out of sync; layout-time listener setup plus an additive preview-only `preview_ready`/existing `ready` handshake recovers even if startup finished before parent hydration, then propagates natural steps without command echoes or iframe/input reset; (2) game announcements repeated a reward prefix and remained after leaving the game; step changes now clear queued feedback/focus; (3) gallery cards showed meaningless zero statistics; empty metrics are hidden while real performance stays; (4) a production deployment replaced Server Action IDs while an editor was open and Save reached the route error boundary. Save now catches failures locally, keeps current edits, and offers reload only after a verified tab-scoped recovery snapshot.

Recovery contract: sessionStorage only; popup id, saved revision and template version scope; validated content plus exact raw website/page buffers; 24-hour TTL; unavailable/quota storage fails safely; newer saved revisions and view-only/archived content are never replaced by automatic restoration; confirmed CAS save clears the snapshot. No database schema, new dependency, environment key or provider permission change. Root coordinates combined checks and release.

Local verification: all 407 popup tests passed, including save-revalidation identity, stale action recovery and CAS regressions; integrated scoped TypeScript, lint, formatting and whitespace checks passed. Added a real-browser regression for game → sign-up → success tab synchronization, clean reward feedback, state preservation after Save, and unsaved edit recovery after route navigation; local lint and test discovery pass, with execution delegated to hosted Browser CI. Hosted full CI and post-deployment acceptance follow. Chrome timed out during the final screenshot action; earlier DOM-backed acceptance remains confirmed. The disposable QA draft remains un-published and is scheduled for cleanup after the final check.

## 14 December 2026 — Popup fixes

Owner brief of 14 December 2026: five popup fixes, one pull request each. Each pull request stacks on the previous one and waits for review; nothing is merged or deployed by this work.

### POP-FIX-101 — Preview switches and leaving the editor

- The "Show teaser" and "Show discount code" switches above the preview are now preview-only (labelled "Preview only"). They never mark the popup unsaved, are never saved, and start from the popup's real settings each time a popup opens. When the real setting changes (Display → Teaser, the success code setting or a chat command), the switch follows it.
- A freshly opened popup always shows "Saved". A privacy link found on the store's site is still added to the draft; it is saved with the next Save, and Publish and Duplicate save it first.
- With unsaved edits, the back arrow and every same-tab link inside the app open "Save your changes?" with Save, Discard and Keep editing. Save leaves only after a confirmed save; a failed save stays on the editor with its message. Discard also removes this tab's backup copy. Links to other websites and typed addresses keep the browser's own "Leave site?" prompt, which now has a browser test proving the tab really leaves once it is accepted (the tab backup is then restored on the next visit, as before).
- Browser Back/Forward buttons are not intercepted; the tab backup still keeps the edits.
- No schema, provider, AI, prompt or dependency change.
- Verification: editor unit tests (54) cover preview-only switches, popup B opening as Saved after previewing popup A, the real setting taking over, the leave prompt (keep editing / save / discard / failed save) and no prompt when clean. The popup browser journey covers Keep editing, the accepted browser prompt, Discard and preview switches staying Saved.

### POP-FIX-102 — Code sent by email, teaser font, preview label

- Owner rule: the discount code is sent to the visitor by email, not shown on screen. "Code hidden" now means "code sent by email". For a popup with a code offer and the code not shown, generated words become: sign-up "Where should we send your code?" / "Enter your email and we'll send your {percent}% off code."; success "Check your inbox" / "Your {percent}% off code is on its way. It can take a minute to arrive."; the success button says "Keep shopping" and closes the popup (also in the Klaviyo export, which has no coupon block in this case). Owner-written words still win. Popups with no offer keep the plain list words.
- New popups made from the library with an approved code start as "Sent by email". Existing saved popups keep their current setting (no stored choice still means "shown on screen"), so no live popup changes by itself.
- The choice is a clear select, "How visitors get the code: Sent by email / Shown on screen after sign-up", in Display (and in the Success settings, the same real setting). It replaces the old success checkbox; the preview switch stays preview-only (POP-FIX-101).
- Review & publish shows a non-blocking note: a Klaviyo welcome email must send the code to new sign-ups; GROS cannot check this. Nothing in Klaviyo is read or changed.
- Fonts: the teaser preview now loads the same `@font-face` files as the popup frame. Every brand font family now falls back to `system-ui, sans-serif` (teaser preview, popup brand rules, Klaviyo export; the shell already had a fallback). The storefront loader's teaser uses `system-ui, sans-serif` and sets no brand font, so it needed no change. App CSP `font-src` now allows https (Global decision POP-FIX-102): `srcdoc` preview frames inherit the app policy, which had blocked brand font files.
- "Preview: nothing is sent" (and the no-offer placeholder note) is no longer drawn inside the popup design. `buildPopup` returns it as `note` and the editor shows it under the preview.
- No schema, provider, AI, prompt or dependency change. Depends on POP-FIX-101.

### POP-FIX-103 — Library shows real-looking templates

- Cause: library cards used `templateReference(...)`, the raw upload with no content and `script-src 'none'`, so the nine-card style showed an empty grid and "Ask first" never drew its question.
- Library cards and the library's full preview now use `libraryPreview()` (`features/popups/library-preview.ts`): `generateContent()` + `buildPopup(..., { mode: 'preview' })`, the same builder as "Your popups". Values come from the current brand (logo, photo, approved offer, fonts, colours, design rules). Anything missing comes from a neutral sample store ("Sample Store", a 10% sample offer, plain colours and a plain wordless sample picture). Question styles start with their first question; reveal styles show all cards.
- Thumbnails keep a full 900px-high desktop viewport, like the own-popup cards, so the whole popup is visible.
- The gallery now reads the brand look with `readBrandInputs(..., { lists: false, privacy: false })`: no Klaviyo list call and no privacy lookup, so browsing stays fast. This replaces the brand-name-only read (GROS-SPEED-004); the brand name comes from the same read.
- This supersedes the earlier "original upload before branding" library preview (POP-002/POP-STUDIO-004) at the owner's request. The admin's own template check still shows the original upload.
- No schema, provider, AI, prompt or dependency change. Depends on POP-FIX-102.

### POP-FIX-104 — Nine-card template fits

- Measured before the fix with the real renderer in Chromium: at the editor's desktop preview (960×640) the popup needed 686px in a 608px box, and on a 375×667 phone 854px in 614px, so "No thanks" and the bottom card row were cut and the popup scrolled inside itself (focus on "Claim my reward" then scrolled the top away). The template itself was unchanged; the shell gave a game no way to shrink.
- Fix in the shared shell, so every template version and every saved popup gets it (no template migration needed):
  - Reviewed runtime: on game popups, `fit()` runs at start, on resize, after images and fonts load. While the popup would scroll inside itself it, in order: clamps the body text to two lines, hides the side picture on phones, shrinks the card layout with CSS `zoom` down to 0.7, then drops the body line and shrinks further (never below 0.45). New runtime hash pinned in `render.ts`.
  - Shell CSS: every step shares one grid cell, so the popup keeps one height across Design, Questions, Sign-up and Success (hidden steps keep their space, invisible, unfocusable and never take a click, even where template CSS makes a part such as the reveal lock visible again). A claim button that appears after the reveal also keeps its space.
- Live GROS-embedded popups get the new runtime at once (it is added when the frame is served), so they shrink to fit without republishing. The new shell CSS (one height, clamping, hiding the phone picture) is stored with each publish, so it reaches a live popup when it is next published. Editor and library previews always use the new shell. Native Klaviyo forms run no JavaScript and are not affected.
- Test: `tests/e2e/popup-fit.spec.ts` draws the nine-card popup (logo, photo, long auto-filled body) at 1440×900, 960×640 and 375×667 and checks that logo, heading, body, hint, all nine cards, the claim button and "No thanks" are inside the popup and the screen, with no inner scroll, before and after picking three cards, that focus does not scroll the popup, and that the height stays the same across steps. Run locally with Chrome: all 6 checks pass; 5 of 6 fail without the fix.
- No schema, provider, AI, prompt or dependency change. Depends on POP-FIX-103.

### POP-FIX-105 — Never use photos that have text on them

- Cause: the popup picker took the first `lifestyle` photo, else any photo; nothing looked at the picture, so a product infographic (badges, claims, arrows) could become the popup photo and be cropped mid-badge.
- Storage and queue: migration `20261214120000_brand_photo_checks.sql` adds `brand_photo_checks`, one row per workspace photo address (catalog pictures and website photos, the two sources of the photo library). It is both the queue and the stored result: `has_text`, `text_coverage` (0–1), `photo_type` (lifestyle | product | infographic | cutout | logo | collage), `has_badges_or_arrows`, `has_watermark`, focal point (`focal_x`, `focal_y`), who checked it (model or sample) and when. RLS on; members read their own workspace; only the server worker (service role in the role and the token) claims, finishes or fails rows, under a two-minute lease (`PT409` for a lost lease, `23514` for an invalid result). Queueing is idempotent (primary key); a finished row is never claimed again; a failed try waits 5, 20, 80 minutes, at most four tries.
- Intake and backfill: triggers queue a photo when the site reader keeps it or the catalog sets a product picture; the migration queues every existing photo once.
- Worker: `runPhotoChecks` (`features/popups/photo-check-worker.ts`) runs in the scheduled sweep (`/api/internal/jobs`), up to 6 photos and 6 seconds per sweep, never throws. With Gemini set up it fetches the picture through the guarded public image fetcher (https/http on standard ports, no private addresses, 4 MB, 4 s), sends it to the `photo-check` agent on the `label` tier (the cheapest Gemini vision model, Flash-Lite by default) through `runAgent`, the budget ledger and the run log. Without a vision model (the default; tests and Claude sessions) an honest sample rule answers without seeing the picture: a file or description naming words, badges or a logo counts as text; anything else keeps the library's kind.
- Prompt library: `photo-check` is registered in `features/admin-console/agents.ts` with its execution guide in `prompt-guides.ts`, wired to the model call through `runAgent`; `prompt-inventory.test.ts` passes.
- Picker: new popups, the library previews, the chat photo picker, the AI edit and the optimization photo lists use only checked photos with no text, no badges/arrows and no watermark: a clean lifestyle photo, else a clean product photo, else none. With none, the popup has no picture and asks "Add a photo" (Brand) instead of using a bad one. Unchecked photos are not used. A pasted image link stays the owner's choice.
- Crop: the chosen photo's focal point is saved as `content.imageFocus` (for that picture only) and the popup sets `object-position` on the picture. The native Klaviyo export does not carry the focal point.
- Migration number: named to sort after the newest migration on main (`20261210105218`); the `2026091409xxxx` range would sort before migrations already applied in production. Renumber at merge time if main moves (D24). Validated locally on a stub schema in Postgres 16 (apply, triggers, backfill, claim/finish/fail, leases, invalid results). The pgTAP file `supabase/tests/brand_photo_checks.test.sql` (24 assertions) runs in the Database workflow; local Supabase could not start here (container registries are blocked).
- Depends on POP-FIX-104. The owner approved the live AI provider for this check once deployed; nothing live was called in this work.
