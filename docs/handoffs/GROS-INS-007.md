# GROS-INS-007 — Inspiration customer journey

Status: review. Owner/task: codex/inspiration-journey.

## Global decision

- GROS-INS-007 (5 Dec 2026): Inspiration adds a bounded optional `q` selection and matching `total`; search covers only the selected authorized collection before pagination. Its original-email viewer accepts only already-authorized display items and server-rendered owner actions. The Use page reads the original only after Observer, active-workspace subscription and hidden-brand checks. No SQL, provider or dependency changes.

### 2026-12-05 — GROS-INS-007 — Inspiration discovery and campaign journey

- Owner request: make the customer Inspiration page substantially clearer around the journey from finding an email to reading it and creating a campaign.
- Browsing: the email collection comes first. Brand management is a compact, initially closed control alongside the page introduction; followed/requested brands, suggestions, Follow and Stop remain available there. Uploads and the block library are small secondary links when enabled.
- Discovery: three collections, bounded search over the authorized subject/sender/domain/readable body before pagination, a scalable brand selector with counts, Design/Text choices, matching totals and a single clear-filters recovery. Selection and pagination remain in the address for Back and sharing. The existing 240-item cap explains how to narrow larger sets.
- Reading: a full original-email viewer with adjacent brand/date/format/context and the next action, desktop/375px widths, previous/next controls, keyboard navigation, Escape and return to the same results. Missing originals have an explicit screenshot/text fallback. Follow errors and success feedback stay inside the viewer. Staff can browse but cannot follow or create.
- Campaign handoff: followed-brand emails offer Use this design in the viewer and card; other brands explain Follow first or the workspace limit. The Use page preserves the authorized original design instead of returning to the escaped text placeholder. Originals are fetched only after approval, active workspace subscription and hidden-brand checks.
- Validation: 71 focused Inspiration tests cover discovery, search before pagination, URL state, unavailable originals, viewer navigation/widths, inline action errors and protected original handoff. Typecheck, focused lint and webpack production build pass. Full local suite: 5,277 passed, 35 skipped, one existing loopback HTTPS-connect test timed out in design-engine/photos.test.ts, matching the pre-existing environment limitation. Browser journeys now expand management explicitly and exercise search/recovery/viewer behavior. No migration, dependency or provider-setting changes. Publication is authorized by the owner's existing push instruction; GitHub checks and deployed visual verification follow.

- Final recovery review: unavailable followed-brand information no longer appears as a reached brand limit. The viewer preserves its chosen width, resets captured-email scroll between items, and wraps its controls within narrow screens.
