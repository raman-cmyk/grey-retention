# Clone pipeline — Phase 1 checkpoint

Status: **code implemented; original two-fixture acceptance unverified**. The owner subsequently instructed continuation with the existing skincare fixture from GROS; the missing gift screenshot no longer blocks implementation. `clone_v2` remains off. The existing planner prompt and Figma worker are unchanged by this phase. The owner-approved seven-phase handoff is [clone-pipeline.md](clone-pipeline.md).

## Implemented

- C1/C5 harness saves the actual planner, source, native image, exported HTML, per-region comparison PNGs, heatmaps, JSON and HTML reports. A shortened render is never stretched to hide missing content. The first report is write-once as `BASELINE.json`; later runs can compare section scores with the earlier report.
- G1/G2/G3/G9 inspect the current planner document before dispatch, including cached and connected-agent plans. Failed plans and all gate reasons checkpoint under the existing lease. GROS displays the gate, sections and full reasons without exposing the planner packet. Actual clipped seam copies count as one physical product; missing catalog links are blocked.
- Gate facts read the current tenant catalog and approved offers independently of the old planner packet. This catches an active approved offer omitted from that packet. Code discounts do not authorize fabricated automatic sale prices or compare-at prices.
- The exact supplied section and whole-email reviewer bases have registered, editable prompt entries, target JSON validation and a Gemini-only runner through existing budget accounting, prompt history and run logs. Whole-email review waits for section checks. Unknown calls checkpoint and are not replayed; costs lacking complete receipts stay unknown.
- Shopify category seeding imports observed classifications only. Most fixture-store types were blank; the owner explicitly approved seven category groupings in chat. Exact product memberships and the approval digest are stored privately. Changing the approved map invalidates its receipt.

## Real fixture results

This run used historical native evidence and a fresh read-only catalog/offer snapshot. No new Figma build or paid Gemini review ran. Original images, brand configuration, account identifiers, catalog details and HTML reports remain private; the public report contains anonymized scores and failure summaries only.

| Fixture               | Capture                                                                                    | G1         | G2         | G3         | G9         | Acceptance |
| --------------------- | ------------------------------------------------------------------------------------------ | ---------- | ---------- | ---------- | ---------- | ---------- |
| `gifts-under-20`      | Stored preview is extracted text; original visual screenshot and native output unavailable | Unverified | Unverified | Unverified | Unverified | Blocked    |
| `skincare-superstars` | Saved source and actual native output, planner and HTML                                    | Fail       | Fail       | Fail       | Fail       | Blocked    |

Observed skincare failures: products/images repeat across sections; some cutouts have no catalog product identity, including the panel labelled as balm under Sun care; descriptions repeat and price blocks contain `USD`; prices do not all match current catalog facts, and neither the hero nor closing band contains the approved offer. The category map's approval does not make unidentified product cutouts valid.

The saved source is 600 × 5415, while the historical blueprint/native output is 5250 px tall. All 19 regions are reported, including the missing 165px tail. The code fix for the original outer-region clamp is retained, but the historical campaign was not edited or remeasured in the database.

### Section scores

These are **unmasked diagnostic SSIM**, not the masked acceptance score: product-only masks, full element/edge/font matches and independent Gemini judgments have not been verified. No region is certified as passing because its diagnostic score is high.

| Region |  SSIM | Region          |  SSIM |
| ------ | ----: | --------------- | ----: |
| header | 0.570 | s10             | 0.750 |
| s1     | 0.313 | s11             | 0.561 |
| s2     | 0.582 | s12             | 0.802 |
| s3     | 0.842 | s13             | 0.541 |
| s4     | 0.574 | s14             | 0.803 |
| s5     | 0.756 | s15             | 0.547 |
| s6     | 0.537 | s16             | 0.595 |
| s7     | 0.814 | footer          | 0.639 |
| s8     | 0.553 | unmeasured tail | 0.801 |
| s9     | 0.910 |                 |       |

### Fixture checklist

| Check                               | Gifts fixture | Skincare fixture |
| ----------------------------------- | ------------- | ---------------- |
| Hero artwork and product scale      | Unverified    | Unverified       |
| Curves and tilted shapes            | Unverified    | Unverified       |
| Shared header/hero background       | Unverified    | Unverified       |
| Mixed text styles                   | Unverified    | Unverified       |
| Approved headline offer             | Unverified    | Fail — G9        |
| Button shape and case               | Unverified    | Unverified       |
| Product crop and subject scale      | Unverified    | Unverified       |
| Different category layouts          | Unverified    | Unverified       |
| Unique category-correct products    | Unverified    | Fail — G1/G2     |
| Hand-drawn arrows                   | Unverified    | Unverified       |
| Real price blocks without filler    | Unverified    | Fail — G3/G9     |
| Gradient band and information tiles | Unverified    | Unverified       |
| Social icons                        | Unverified    | Unverified       |

The local HTML report carries each supplied distinctive-detail checklist; unjudged items remain unverified. The failures above follow directly from code gates. Whole-email review did not run because section checks did not pass.

Comparison processing took 1882 ms in the recorded local run. Historical end-to-end build time and total cost are **unknown**, and no new paid review ran. This is the initial diagnostic baseline, with no previous phase score to claim an improvement over.

## Next acceptance requirements

The owner's subsequent instruction overrides the original implementation pause: proceed using the skincare source already in GROS. Phase 2 measurement and Analyst implementation are tracked in [clone-phase-2-report.md](clone-phase-2-report.md). The historical two-fixture acceptance remains unverified. A live run still needs the intended owner session, connected worker and Gemini credentials in the secure environment, preserving existing spend caps. Reconcile missing product-cutout identities and obtain complete cost/time receipts before claiming real end-to-end acceptance.

Reproduction and private manifest instructions: [tests/clone-fixtures](../tests/clone-fixtures/README.md). No migration, hosting purchase, budget increase, email send or production activation is included.
