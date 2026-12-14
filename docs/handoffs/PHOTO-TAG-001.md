# PHOTO-TAG-001 — Photo tags and design quality

Owner request, 15 December 2026: the reference clone ("Make this design yours") produced poor designs. Example: a skincare reference's circular photo of people was rebuilt with a client's jar infographic in a circle, so its printed labels and badges were cut off.

## Why it happened

- The designer never saw the brand's photos, only their addresses, and could use only the catalog's first photo per product plus confirmed photos.
- It copied the reference's crop (a circle) whatever the photo held. Cut-outs were never offered to it.
- The rendered check measured box positions only, so a circle in the right place passed with words cut off.
- The writer ran on Gemini 3.5 Flash-Lite at low thinking under a $1 ceiling.

## What changed

- **Photo tags** (`features/photo-tags/`, table `brand_photo_tags`, route `/api/internal/photo-tags`, workflow `photo-tagging.yml` every 15 minutes behind `SCHEDULED_JOBS_ENABLED`). For workspaces with a real Klaviyo catalog, every catalog photo, every photo of each product's own Shopify gallery (`<product>.json`, read once per product) and every website photo is queued. The Photo tagger (Gemini 3.5 Flash-Lite, low thinking, by default) labels six photos per call on the workspace's own AI allowance: kind, words on the photo, people, plain background, crop safety and a one-line description; code adds the width and height. Leased claims, three tries, and a used-up allowance puts photos back without using a try. With the fake AI, photos are found but nothing is tagged or charged.
- **Brand page → Images → Photo check**: counts by kind, how many photos have words on them, and what is missing (lifestyle with people, clean product shots, wide photos, close-ups, group shots) with why.
- **Reference clone** (`features/email-replica/`): the designer gets every tagged photo (`store.photos`, best first) and each product's cut-out (stable placeholder address, swapped for the signed link when compiled). New rules: choose photos by slot; crop only photos marked crop "any"; cut-outs for circles; product-led section when no people photo exists. `photo-crop.ts` rejects in code any photo with words on it (or not looked at yet) placed in a circle, rounded mask, cover crop or box of another shape; the finding goes to the one correction.
- **Design inspector** (`inspector.ts`, `inspect-run.ts`): after rendering, the phone version only (owner's choice) is captured in up to seven slices and checked for cut-off text, cropped photos, wrong photos, stretched photos, legibility, layout and brand. First-attempt findings join the geometry findings in the one correction pass; findings left after it are shown in the campaign modal as phone check notes. An inspection interrupted mid-call is never repeated. Desktop capture and the code geometry check are unchanged.
- **Models and allowance**: new priced models Gemini 3.1 Pro Preview, Gemini 4 Hydrogen, Neon and Carbon (prices read 2026-12-15; Gemini 4 cached input is counted at the full input price because none is published), and a `high` thinking level. Admin → AI cost → Design models lets a super admin choose the model and thinking for the design builder, correction, inspector and photo tagger, and the per-design allowance ($0.25–$20, logged). Defaults: Neon high for the build, Neon medium for the correction, Hydrogen medium for the inspector, $3 a design. A saved choice beats `GEMINI_REPLICA_MODEL`; each store's own daily and monthly AI limits still apply. `reserve_reference_design_usage` now reads the allowance instead of a fixed $1.

## Contracts

- Migration `supabase/migrations/20261215010000_photo_tags_design_models.sql` (rename to the next free version at merge, D24).

- New table `brand_photo_tags`; service-only commands `queue_brand_photo_tags`, `claim_brand_photo_tags`, `record_brand_photo_tags`, `release_brand_photo_tags`. Members and operators read their own rows.
- New tables `ai_step_models`, `ai_design_settings` (admin RPCs `admin_ai_design_settings`, `admin_set_ai_step_model`, `admin_set_design_allowance`).
- `reasoningEffort` gains `high` (provider contract, runtime, Gemini `HIGH` level with 32k thinking room, OpenAI `high`).
- `Known.photoCheck`, `CaptureDesign` third argument `{ tiles }`, `ReplicaInput.store.photos`.

## Verification

- Unit tests: photo tags, gap report, crop check, galleries, image sizes, tag results, design models, inspector findings, worker repair/notes/no-repeat paths, compile placeholder swap, Gemini high thinking, admin card, Brand page photo check. Prompt inventory includes the Photo tagger and Design inspector.
- Database: `supabase/tests/brand_photo_tags.test.sql` (queue, claim, pass-over, three tries, record, release, roles, admin choices); `reference_design_budget.test.sql` pins the allowance to $1 for its existing checks and proves a raised allowance is used.
- Reviews: code reviewer and RLS/migration reviewer findings fixed (schedule check accepts tagged photos and cut-outs by stored path; a capped workspace no longer blocks others; unknown tagger outcomes are not repeated; galleries are read before their catalog photo is queued; height:auto is not a crop; hidden products' photos are excluded; chat replicas keep their earlier thinking level; inspection skipped for overflowing renders; queue cap lock; maintain revoked).
- Generated types were not regenerated (no Docker): `features/photo-tags/store.ts` and two readers use typed overlays/casts until `pnpm supabase:types` runs. Docker was not available in the session; CI runs the database job.
- Not verified live: no paid model call, no live tagging run and no live design were made in this task.

## PHOTO-TAG-002 — One photo check

Owner request, 15 December 2026, right after PHOTO-TAG-001: the popup photo check (POP-FIX-105, `brand_photo_checks`) and the email photo tags (`brand_photo_tags`) were both looking at every photo. They are now one.

- `brand_photo_checks` is the only photo check. One look (`photo-check` agent, version 2026-12-15.1) answers the popup questions and the designer's: kind, people, plain background, crop safety and one line; code adds width and height. Model and thinking come from the AI page's photo tagger choice (Gemini 3.5 Flash-Lite, no thinking, by default).
- Photos checked before the merge keep their popup answers and stay usable by popups. With time left after the due checks, the route gives each one a second look for the details (`claim_photo_details`, `finish_photo_detail`, `end_photo_detail`: its own lease, three tries, budget waits give the try back). Until then the designer may use them but never crops them.
- Product galleries: `/api/internal/photo-checks` first reads new products' Shopify galleries (12 s, 24 a run) and queues their photos with the product (`queue_gallery_photo_checks`, `product_galleries`).
- What `brand_photo_tags` had learnt is copied in by the migration (details added to known photos; other tagged photos become finished checks). Its commands are revoked; the table stays read-only. The `/api/internal/photo-tags` route, `photo-tagging.yml` workflow and `photo-tagger` agent are removed.
- Readers (`features/photo-tags/store.ts` `readPhotoTags`) now map `brand_photo_checks` rows; the reference designer, schedule check, phone inspector and Brand page Photo check are unchanged otherwise.
- Migration `supabase/migrations/20261215030000_photo_checks_merge.sql`; tests `supabase/tests/photo_checks_merge.test.sql`, `features/photo-tags/store.test.ts`, `features/photo-tags/galleries.test.ts`, the worker's detail phase in `features/popups/photo-check.test.tsx`.
