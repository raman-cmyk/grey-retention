# Staged reference clone engine

The replacement owner handoff is [clone-pipeline.md](clone-pipeline.md). It requires seven sequential phases behind `clone_v2`. The owner subsequently instructed continuation with the existing skincare fixture pulled from GROS; the missing gift screenshot does not block implementation. [Phase 1 report](clone-phase-1-report.md) preserves the historical baseline, and [Phase 2 report](clone-phase-2-report.md) records the new raster measurements and Analyst adapter. The earlier foundations below are retained library work; they do not certify later phases or switch the production planner/worker.

GROS-FIGMA-010 implements the owner's staged-design specification. This is an implementation and rollout record, not a claim that automatic production generation has passed visual acceptance.

## Implemented

- Code slices the actual source and native render without stretching away height differences. Header and footer regions participate in coverage. Local-window masked SSIM, full comparison images and difference heatmaps provide a reproducible baseline.
- Separate registered prompts cover reference analysis, brand slot mapping, copy fitting, scene planning, artwork critique, section building, section review, whole-email review and targeted repair. Prompt history and the existing `runAgent` adapter apply. Brand book injection belongs to mapping and copy, rather than the structural analyst/builder.
- The internal planner has strict output types, owned-asset checks, complete element coverage, actual-font measurement receipts, measured-box validation, independent native-image review and bounded repair routing. Unknown external calls remain paused; successful stages replay from checkpoints. At most three independent stages run concurrently. Repair does not change passing sections or locked reference geometry.
- Native artwork supports paths, gradient fills, per-corner radii, styled text runs and image masks. Existing native panel export flattens unsupported email-client graphics from the saved Figma layers; ordinary coded content and delivery tags remain live.
- Product compositing uses generated backdrops plus real immutable cutout pixels, with source digests, visible-area checks and masked SSIM from the final composition. Opaque packshots and hidden or clipped products are rejected.
- Offline English OCR uses pinned worker-only Tesseract and language packages. Phase 2 adds word boxes, ink colours, cap-height estimates, multi-pass/targeted OCR, region grouping, stroke/filled-contour tracing and linear-gradient sampling. Raw components remain recoverable through group membership. Font-ink-to-native-frame binding and independently verified complete element coverage remain required.
- A persistent container runner polls the existing leased GROS Figma queue, retains private OAuth/receipts on a volume and exposes local health. It does not requeue unknown outcomes or change spend limits.

## Source-capture defect found by the real baseline

The saved test source image is 600 × 5415. Its old blueprint and native draft total only 5250 px. The measurement implementation silently capped outer header/footer regions at 400 px. The missing 165 px agrees with a 565 px footer being reduced to 400 px. No automatic adjustment of the private campaign or speculative database geometry was made.

Measurement now preserves outer regions up to 2000 px and rejects larger unsectioned regions explicitly. The measurement engine version is bumped so canonical captures can be refreshed. Planner intake, connected-agent intake and new native completion reject an inconsistent screenshot/blueprint pair before it can be called a verified result. Existing completed drafts are preserved as historical evidence.

## Rollout still required

The staged planner/reviewer is a tested internal engine with typed worker ports; the existing production button has not been silently switched to it. Complete the canonical capture refresh, full element/contour detection and native-font geometry binding, connect generation/review/targeted native repair to the persistent worker, and preserve feasible live headlines/prices/buttons during hybrid email export. Then run the owner's real-email test set. The supplied gift-reference case and nine additional real references are acceptance cases, not synthetic tests that may be reported as real proof.

Before enabling staged readiness, bind each quality report to the actual source, planned document and native render digests under the live tenant/job lease. Neither an elapsed repair budget, a model's `PASS`, a masked blank panel nor a standalone transport proof may mark a campaign ready. Any unresolved section remains visibly flagged with its defects. No new budget ceiling, provider purchase, seat or sending authority is introduced.

### Runtime continuation, 16 December

The secured production endpoint now uses GROS's existing Gemini configuration and budget ledger. The owner-requested draft reached the staged queue; all eighteen source regions matched the refreshed canonical capture. A small real Analyst call passed. Its first schema rejection was explicitly non-billable and reconciled before retry; uncertain historical calls remain held. A subsequent call exposed incomplete local OCR, so the source measurement now runs bounded 3× OCR and stores new measurements under an explicit revision rather than overwriting earlier receipts.

The runtime adds owned-asset pixel inspection, measured canonical groups, whole-email mapping, factual copy checks, native font calibration and an actual Figma text-ink feedback loop. Button text stays separate from its background geometry. Native construction operations are selected by a vision Designer that sees the source crop, then executed through fixed validated Figma code in bounded batches. The Designer uses the existing Gemini provider; this is not a Claude creative-model call. Independent family separation remains an acceptance concern for the review adapter.

Existing product cutouts are inspected and reused; opaque product photos cannot satisfy cutout slots. Mapper and copy failures are projected to the normal GROS section-gate report. Staged readiness additionally requires an acceptance receipt bound to the exact source, saved frame, native preview and HTML with export SSIM at least 0.95. The complete review, generated-scene, hybrid-export and persistent-worker integration are still being connected and verified. These modules are not a claim that the live draft or whole pipeline has passed acceptance.

## Container preparation

The owner confirmed there is no existing host and requested this container setup. Deploy it to a Linux Docker host once one is available; no host or hosting subscription has been provisioned. The build excludes local credentials, OAuth, proof artifacts, private source images and dependency folders.

```sh
# Run at the repository root. Supply FIGMA_WORKER_SECRET securely in this shell.
docker compose -f workers/figma-proof/compose.yaml build
docker compose -f workers/figma-proof/compose.yaml run --rm -it --entrypoint sh figma-worker
```

Inside that one-time operator container, authorize the persistent profile with the real Claude Code CLI:

```sh
export CLAUDE_CONFIG_DIR="$FIGMA_PROOF_STATE_DIR/claude"
workers/figma-proof/node_modules/.bin/claude mcp add --transport http --scope user figma https://mcp.figma.com/mcp
workers/figma-proof/node_modules/.bin/claude mcp login --no-browser figma
```

Use the intended official Figma account. Open the printed consent URL on the operator's device and paste the redirected URL back into that terminal if requested. OAuth and refresh credentials stay in the persistent volume, not the image or repository. This initial authorization is separate from ChatGPT's connected Figma account; routine designs use MCP without browser automation. No Claude creative model prompt or subscription login is required by the deterministic transport.

After leaving the operator shell:

```sh
docker compose -f workers/figma-proof/compose.yaml up -d
docker compose -f workers/figma-proof/compose.yaml ps
```

Health means the runner is connected and available; it is not a declaration that a campaign passed visual review. Back up the persistent volume securely. Never clear intent files or requeue an unknown write without reconciling its saved provider receipt.

## Unbilled baseline command

Private image files and blueprint stay outside the public checkout:

```sh
node --import ./scripts/ts-register.mjs scripts/clone-baseline.mjs /private/source.json /private/reference.png /private/native.png /private/report
```

The command saves diagnostic comparisons and a report. An unmasked baseline is never labelled a visual-quality pass. It makes no model call, purchase, account mutation or email send.

## 17 December continuation

The actual source run exposed missing one-pixel dividers and a background split, plus semantic path-reference errors. Pixel-based targeted refinement, explicit bounded semantic correction and disjoint 25-element analysis batches address these without silently passing missing geometry. Completed identical measurement inputs reuse their earlier answers. The original timed-out large hero call and its reservation remain held; the bounded batches have different inputs and independent receipts.

A native-evidence endpoint and GROS Open in Figma link expose a saved frame before readiness without claiming it passed. Hybrid native-layer capture and live-text table export have real Figma/Chromium API proof on a small disposable frame. That proof is not the completed skincare design. Full automatic worker integration, independent existing-provider review, mobile export and final G10 acceptance remain unfinished.

The eighteen source answers are now saved. Source inspection also exposed glyph counters being treated as decorative shapes, merged product pairs, missed smaller price typography, and uncertain OCR. Measurement refinements preserve the raw component record. Product segmentation proposals are independently decoded and checked against actual source edges; they are not automatically certified. The segmenter uses the existing label-purpose Gemini model. OpenAI image support is an opt-in adapter for the independent reviewer, with actual decoded-pixel reservation bounds. Default text-only behavior remains unchanged. Native readback has a real Figma API proof; full skincare review and export remain unfinished.

The source preparation adapter now keeps original analysis receipts, verifies local pixel masks and package completeness, separates spatial OCR blocks and carries measured paths into native construction. Ambiguous new fragments use the existing batch analyst through GROS with its existing key, model settings and budget. The worker container pins OpenCV/NumPy for this local measurement step. A real disposable native proof confirmed editable raised cents and struck comparison text. Full customer native review, responsive export and final acceptance remain in progress.

## Resumable native runner and acceptance

The container now routes staged jobs through `clone-workflow.mjs`, while ordinary native jobs retain their existing path. The server's source-state manifest restores the authoritative measured revision and verified object masks. Completed map/font/copy stages reuse their checkpoints; a pending batch reaches the same strict recovery checks instead of being treated as a completed answer. A known unbilled cap rejection can continue only through ordinary metered execution. Unknown provider/native outcomes still require reconciliation.

Native construction publishes its actual saved frame and capture to GROS before final readiness. Retained actual-font screenshots are uploaded by digest for glyph visibility checks. A fixed review route uses the existing OpenAI setup as an independent family from the Gemini Designer, with no-dispatch request preflight and unchanged accounting. Code-owned geometry, image identity/placement, paint order, gradients and section uniqueness can veto a model PASS.

The final server export gate renders HTML itself at desktop and phone widths. Required live text must be present and visible, links and artwork words must survive, overflow is blocked, and desktop output must reach SSIM 0.95 against the saved native frame. Acceptance binds the source, file/frame, HTML and both preview digests. The current mobile composition and generated/repair paths still require real fixture acceptance; a connected function is not a verified successful design.

An insufficient design allowance now pauses the same queue job with saved receipts. It becomes claimable only when actual remaining headroom covers the next request. An optional service-only owner approval can change one design's ceiling without changing defaults, other designs, unknown holds or stricter tenant/package caps. No ceiling is increased merely by deploying this mechanism. The proposed five-dollar skincare test approval is still pending.

The real footer's semantic row is now split into four physical icon slots by measured component overlap. Icon OCR stays diagnostic. Six pinned local platform vectors are available only with a matching verified owned destination; unsupported or missing links remain flags. A disposable real-Figma proof verified editable vectors, scaling and cleanup without creative-model spend. It is not the new skincare email.

## Claude for new reference designs

After applying the Anthropic accounting migration, set the GROS server's `ANTHROPIC_API_KEY` and select `designProvider: anthropic` in the intended workspace's existing clone configuration (`figma_clone_settings.config`). Only new reference jobs for that workspace use Claude Opus 5.5. Existing jobs retain their saved provider. The Figma worker receives its prepared instructions through the leased GROS API.

Claude handles reference analysis, brand mapping, copy, and native layer planning. Sonnet uses the actual section crops for mapping and prepares the copy. Opus constructs the native layer plan from the measured geometry and approved content. A saved, billed Opus mapping truncation may receive one separate compact Sonnet recovery under the same design allowance. The reference blueprint, original screenshot, code checks, and independent visual review still apply. Every Claude request reserves its estimated cost against the existing design and workspace budgets before it is sent. Missing credentials prevent a Claude run from starting. A provider timeout with uncertain charges keeps its reservation and is never blindly retried.

For Claude mapping, the stable brand context and inspected asset sheets are sent as one five-minute prompt cache prefix. Each section still receives its own source crop and locked sibling decisions. GROS assumes a cache miss when reserving and settles cache writes, reads, ordinary input and output using Anthropic's reported token counts.
