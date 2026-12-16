# Clone phase fixtures

The real screenshots, catalogs, category approvals, planner packets and report artifacts are private. Put them in `private/` here or an external directory. `private/` and `runs/` are ignored by Git and Docker. Never commit client data or signed asset links.

The owner supplied two initial acceptance cases: `gifts-under-20` and `skincare-superstars`. Neither synthetic unit tests nor a transport proof counts as either acceptance run. Add eight more real cases before claiming the ten-email set.

Create a private manifest using the shape below, with paths relative to that manifest:

```json
{
  "fixtures": [
    {
      "id": "gifts-under-20",
      "title": "Gift reference",
      "tenantId": "11111111-1111-4111-8111-111111111111",
      "referenceId": "22222222-2222-4222-8222-222222222222",
      "jobSnapshot": "job.json",
      "reference": "reference.png",
      "blueprint": "blueprint.json",
      "render": "figma.png",
      "categoryMap": "category-map.json",
      "evidence": "reference-evidence.json",
      "designerFamily": "unknown",
      "sections": [
        {
          "sectionId": "s1",
          "distinctiveDetails": ["Square uppercase CTA"],
          "masks": [],
          "masksVerified": false
        }
      ],
      "checklist": [
        {
          "id": "button",
          "label": "Button shape and case",
          "sections": ["s1"],
          "detail": "Square uppercase CTA"
        }
      ]
    }
  ]
}
```

Historical capture (no provider call or write to GROS):

```sh
node --import ./scripts/ts-register.mjs scripts/clone-harness.mjs tests/clone-fixtures/private/manifest.json tests/clone-fixtures/runs/phase-1
```

Live capture uses the current authenticated `start`/`read` flow, with a saved request intent and campaign identity. It creates drafts and can consume the existing design allowance; it never schedules or pushes. Supply `GROS_APP_URL`, the intended workspace owner's `GROS_SESSION_COOKIE`, `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` securely in the environment. No secret is printed or stored in reports. A working Figma worker is still needed. Do not start a second capture after an unknown outcome; reconcile `capture-intent.json` first.

```sh
node --import ./scripts/ts-register.mjs scripts/clone-harness.mjs private/manifest.json private/phase-1 --live
```

For real Gemini reviews add `--review` and `GEMINI_API_KEY`. The script forces Gemini through the existing budget ledger, prompt edits/history and run log; it does not change caps. Current server modules need Node's type transform and the server-only condition:

```sh
node --experimental-transform-types --conditions=react-server --import ./scripts/ts-register.mjs scripts/clone-harness.mjs private/manifest.json private/phase-1 --review
```

Review intents checkpoint before provider calls. Unknown calls are not replayed. A reused checkpoint does not imply zero historical cost. Unavailable time/cost stays unknown. The first report is saved once as `BASELINE.json`; pass `previousReport` in a later manifest to show section score deltas. Keep the original baseline directory when comparing phases.

`clone_v2` activates Phase 1 plan gates only. Set server `CLONE_V2=true` and `CLONE_V2_CONFIG_JSON` to a tenant-keyed object with `enabled`, `categories` and `references`. Category map shape is validated by `categoryMapSchema`; its approval digest must equal `categoryMapDigest` for the exact membership/evidence revision. Reference evidence is keyed by the actual screenshot SHA-256 and records section categories, offer locations and audited repetition exceptions. Missing evidence blocks. No category is approved merely because it was scraped or proposed. Keep the flag off until the owner approves the map and reports.

Phase 1 does not certify final readiness: full element/edge/font measurements arrive in later phases. The report distinguishes visual review, verified masks and diagnostic SSIM. A whole-email review runs only after all section checks pass. Gmail/Outlook client acceptance and G10 belong to later phases.

For historical diagnostics, `factsSnapshot` may name a private read-only GROS snapshot containing `tenantId`, `observedAt`, `catalog`, `offer` and source evidence. It must belong to the fixture tenant; the original planner is preserved unchanged. The run saves gate inputs alongside the planner. Live gates always read authoritative current catalog/offer facts. With multiple approved offers, configure `offerCode` explicitly. `blockedReasons` records known missing-source conditions in the report.
