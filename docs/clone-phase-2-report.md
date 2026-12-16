# Clone pipeline — Phase 2 checkpoint

Status: **measurement implementation and Analyst adapter built; live semantic acceptance unverified**. The owner instructed continuation with the existing skincare fixture pulled from GROS. The missing gift screenshot is no longer an implementation prerequisite. `clone_v2` remains off, and the production planner/worker dispatch is unchanged.

## Actual source measurement

The original screenshot and stored blueprint were retrieved read-only from the existing GROS job. Private pixels, account identifiers and source packets remain outside the public checkout. The cold local run used the pinned offline English OCR worker, without a paid model call.

| Observation                     | Measured result                                     |
| ------------------------------- | --------------------------------------------------- |
| Original image                  | 600 × 5415 px                                       |
| Historical stored layout        | 600 × 5250 px                                       |
| Regions processed               | 19: header, 16 sections, footer, unmapped tail      |
| Missing extent retained         | 165 px in a separately labelled region              |
| Canonical candidate groups      | 601; these are not certified semantic elements      |
| OCR words                       | 392                                                 |
| Traced candidate paths          | 647; includes raw components and uncertain strokes  |
| Tilted full-width ribbon        | −3.996°, source-section box x=0, y=364, w=600, h=78 |
| Left hand-drawn arrow candidate | Source-section box x=127, y=244, w=49, h=29         |
| Closing gradient                | Linear fit at 124.348°, five sampled stops          |

The old height mismatch remains explicit. No private database geometry was guessed or changed. Candidate counts include noise, fragments and potentially merged regions. No claim is made that every visible element has the right semantic role or that the source is ready for a faithful native reconstruction.

## Implementation

- C2 measures OCR words, pixel components, colour regions, photos, physical ribbon tilt, per-word ink colour/density and cap-height estimates. Grouped regions preserve every raw component exactly once. Font size is an estimate, not a native Figma text-fit receipt.
- C7 traces directed pixel contours, preserves holes and simplifies with bounded error. Low-contrast stroke detection recovers faint curves; uncertain symbols are not used to mask away arrow pixels. Path coordinates already include physical tilt; their transform rotation is zero to prevent rotating them twice. Linear-gradient fits retain sampled stops.
- Full-resolution crops, JSON and SVG overlays are saved per region. The standalone report links measured words, boxes and contours; actual semantic roles and styled runs appear only after validated Analyst output is available.
- The exact supplied Reference Analyst base is registered and editable in the admin prompt library and executed through `runAgent`, with the existing Gemini provider, accounting, prompt history and run logs. Calls are bounded to three at a time. Output allowance scales with measured inventory, capped at 24,000 tokens; existing monetary ceilings still apply.
- Validation rejects missing/invented element IDs, changed measured text or rotation, invalid word/run coverage, invented paths and scene-product boxes. Paths and gradients resolve from code-owned shape IDs. Model-proposed missed boxes remain `measured=false`. A missing shape, uncertain coverage or unsupported detail cannot become certified by model assertion.
- The explicit analysis command re-reads and authorizes the live GROS job, verifies source pixels and every crop against that job, then checkpoints each call before execution. Successful siblings save even if another call fails. Unknown calls require reconciliation; they are never automatically retried or reported as zero cost.

## Run commands

Use a normal Node 22+ runtime with the root and isolated worker dependencies installed. Keep source packets and output outside the public checkout:

```sh
node --experimental-transform-types --conditions=react-server --import ./scripts/ts-register.mjs scripts/clone-measure-reference.mjs /private/gros-snapshot.json /private/measured-output
```

The separate metered command requires the existing secure Supabase/Gemini environment and the diagnostic tenant enabled through `clone_v2`. It preserves the existing reference-email budget identity and spend caps:

```sh
node --experimental-transform-types --conditions=react-server --import ./scripts/ts-register.mjs scripts/clone-analyse-reference.mjs /private/gros-snapshot.json /private/measured-output
```

## Remaining acceptance

Validation: the full suite passes 7,750 tests with 43 environment-gated skips. TypeScript and changed-file ESLint pass. All 19 measured crops verify against the actual source pixels, and all 19 report overlays load in a local browser without page errors. Production build verification is recorded in the build ledger.

The real Gemini analysis has not run in this local session: secure provider credentials are absent, and the existing deployment CLI login is expired. Read access to the GROS fixture is working. This does not block measurement or further code implementation, but semantic roles, mixed-style runs, scene briefs and complete element coverage must stay unverified until that actual call is inspected. No provider login, subscription, budget change or email send occurred.

The saved source map still needs a canonical refresh before native generation. Native font fitting, Designer integration, export parity and targeted repair remain later-phase work. This checkpoint is not automatic production readiness or acceptance of the old native draft.
