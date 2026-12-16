# GROS Figma backend proof

This contains a working private MCP proof plus a shared GROS dispatch/return adapter. The production switch is off until the application and persistent worker are deployed and configured.

## What is real

The worker launches the pinned genuine Claude Code runtime through the Agent SDK and connects its official remote Figma MCP session. A small GROS-owned command plugin uses the documented mods API (`$.mcp.call`) to execute prepared tool calls directly. These commands do not submit a model turn. Model calls are denied, API/subscription credentials are stripped from the child environment, and every command requires measured Claude cost of zero. No MCP client identity is spoofed or OAuth token extracted.

The backend compiler turns a validated, bounded content/palette document into editable native Figma text, frames and an image slot for desktop and phone. All customer text is JSON-serialized as data, never interpolated as executable script. The concept fixture is fictional and is not a live campaign. It is a fixed proof composition, not evidence that Claude autonomously creates better emails.

## Setup

From the GROS repository root, use Node 22+ and install the isolated worker package:

```sh
npm ci --prefix workers/figma-proof
node workers/figma-proof/preflight.mjs
```

Private OAuth state and receipts default to `.audit/figma-proof`; mount this on persistent private storage before deploying. Authorize the worker once using the Claude CLI with `CLAUDE_CONFIG_DIR` pointing to that directory's `claude` child. A ChatGPT Figma connection is separate. Never commit or upload that credential directory.

`preflight.mjs` opens an SDK process without submitting a model prompt, reads MCP status/tool names and closes it. `command.mjs tools` runs the deterministic tool inventory command. `command.mjs call` runs only the prepared operator request in the private directory. This is not an HTTP endpoint or a general tenant tool proxy.

## Execution and recovery

`run-stage.mjs` executes a request only after `checkedRequest` validates the tool, bound proof file and approved canvas code. Image generation is confined to the proof photo node and is refused once generated. Screenshots are tied to the proof frame. The worker uses an exclusive lock and writes an intent before each external operation. It saves the actual provider receipt before the caller validates and checkpoints the domain output. A lost answer or an existing receipt stops the stage; it never blindly creates another file/image. Reconcile the provider result before clearing an intent. A process crash can also leave a lock; check the process has stopped before recovery.

Each SDK invocation starts a fresh subprocess. The observed runtime session IDs and saved provider-owned node IDs, image-fill checks, text counts, fonts and bounds are the persistence evidence. A model saying “done” cannot pass this proof. Measured Claude cost is checked independently of Figma credit consumption. One image uses the already-included Figma AI credits; the exact credit count is provider-metered. No extra credits, seats or API budget are purchased.

## Important limits

- A successful write/read is transport and editability evidence, not proof of design taste, commercial lift or inbox rendering.
- Tenant-bound job dispatch and native HTML return are implemented below. Hosting the worker with private persistent OAuth storage and activating the production switch remain deployment work.
- Native export supports the managed text, button, image, divider and nested row layers produced by the compiler. It reads actual saved values and emits email tables with live links/footer tags. Unknown layers, mixed fonts or replaced image hashes stop export for review rather than returning stale content. Arbitrary Figma artwork is not a supported general-purpose HTML converter.
- Direct Figma export URLs were blocked from this environment by an AWS WAF challenge (HTTP 202, empty body). The working export route is `use_figma` with `await frame.screenshot()`, which returns inline SDK image blocks. `inline-assets.mjs` validates JPEG/PNG signatures and `export-previews.mjs` saves them. No browser or WAF bypass is used. The file/node links remain inspectable in Figma.
- The owner's $20 experiment budget has been spent on one Figma Full seat. Further paid model usage or add-ons require separate authorization. Production Gemini settings are unchanged.

Documented runtime route: https://code.claude.com/docs/en/plugins/mods/api and https://code.claude.com/docs/en/plugins/mods/reference. Figma Plugin API workflow: https://github.com/figma/mcp-server-guide/tree/main/skills/figma-use. This worker does not require a Claude API key for deterministic MCP commands; autonomous model generation is a separate stage.

## Repeatable end-to-end proof

After the one-time OAuth setup, run the complete workflow from the repository root:

```sh
node --import ./scripts/ts-register.mjs workers/figma-proof/proof.mjs --new-proof
```

`--new-proof` is required before creating the initial checkpoint, so an accidental invocation cannot create a new file or spend image credits. The eight phases persist their progress, run in fresh CLI processes and stop on ambiguous plans, provider failures, unknown usage or unreconciled writes. After completion, running the command again returns the saved result without repeating any tool calls. A missing or corrupted stage result requires explicit reconciliation from its private receipt. The prototype uses the synthetic `sample.json`; it is not wired to customer campaigns.

## Brand workspaces and reference-led drafts

`brand.mjs` runs the same genuine Claude Code MCP transport for a private brand packet. It creates **one file per GROS tenant**, with Brand Guidelines, References and Campaigns pages. The official MCP inventory has no folder-creation tool; Figma's folder-create REST endpoint requires an Enterprise private OAuth app. Professional workspaces use files; an existing project ID can optionally be supplied at file creation. This does not create or bill seats.

`features/figma-design/source.ts` reads the real brand's existing Store, current Brand Book and guideline-file list, using the authenticated tenant context. Staff are refused. Reference reads reuse GROS's subscriptions, hide list and age checks before accessing the private measured blueprint. PDF files are listed as source documents; a PDF's unparsed contents are never represented as already understood rules.

`workspace.ts` writes an inspectable brand board and versioned context to Figma. The remote runtime requires `getSharedPluginData`/`setSharedPluginData` (namespace `gros`); private plugin data is unsupported. Shared metadata is an idempotency/traceability aid, never an authorization credential. Keep the file's actual sharing restricted to its brand's authorized people; client isolation uses separate files, server tenant authorization and the private worker binding.

`reference.ts` uses the existing GROS brand swap and approved copy/offer inputs to turn a stripped competitor blueprint into native editable Figma text, frames, buttons and image fills. Both 600 px and 375 px layouts are built. The References page keeps a structure-only rendering; competitor copy, logos, assets and offers are excluded. Exact-copy mode refuses unsupported sections. Explicit Remix mode derives a hero/product-grid hierarchy from a visual reference and composes native sections using locked copy, real catalog products and the brand palette; it is a controlled composition, not a claim of pixel-for-pixel replication. Source image fills come only from the supplied brand context. The supported `upload_assets` tool issues one-use upload URLs; `asset-cache.mjs` posts bounded JPEG/PNG bytes, checks the actual provider placement ID, and caches it for this file. Canvas code reuses file-local image fills; it never calls the unsupported `createImageAsync`. Native images use FIT so text inside product artwork is not cropped. Font substitutions and missing assets are reported; missing assets stop the job's completion. This is a deterministic reference adaptation, not an autonomous Claude creative-design turn.

```sh
node --import ./scripts/ts-register.mjs workers/figma-proof/brand.mjs /private/brand-packet.json
```

The packet contains `workspace`, `planKey`, `jobId`, `referenceId`, optional `mode` (`copy` or `remix`), and `swap` (existing `SwapInput` without cropper/keepLook), optionally `projectId`. Custom brand image domains must be explicitly approved in the private operator `assetHosts` list; the default is only `cdn.shopify.com`. Never populate this operator allowlist from an untrusted HTTP form. In a proxy environment use Node 24 with `--use-env-proxy`; no browser is needed. This operator CLI is not an untrusted HTTP tool proxy. Brand bindings and job checkpoints are under the private state directory's `brands/<tenant UUID>` path. Reusing a completed job performs no external writes; changing its frozen input is refused. New jobs reuse the tenant's bound file and latest guidelines. Lost outcomes leave a receipt/intent requiring canvas reconciliation. Do not delete these files to force a retry.

The authenticated source adapters and private headless worker are implemented; the deployed GROS “Use this design” action still uses its current pipeline. Enabling this path there needs a persistent worker, encrypted OAuth storage and tenant job dispatch. This operator proof does not claim that deployment, an autonomous model designer or round-trip email HTML conversion is complete.

The first live reference was a plain-text email whose measured fragments produced repeated copy and no design hierarchy. It passed transport checks but failed visual review. The new `designProblems` gate refuses that pattern (missing wordmark/headline/CTA or repeated long copy) before writing. Visual Remix was then checked with brand-owned product images, true typefaces, phone stacking, no text overflow and fresh-process readback. The bad test frames are retained as hidden, rejected work. The quality gate is structural; it cannot replace a real design review.

## Full archive and unified return path

`archive-source.ts` collects the complete paginated product/image catalog plus the saved logo variants, fonts, kit, profile, tokens, preferences, findings, offers, profile sections, corrections and guideline-file metadata. The current Brand Book is also on the Guidelines board. Raw customer, order, contact and credential tables are excluded. Brand Assets is a fourth page: every source record is retained, while only identical image URLs share one byte upload. Related source records and unavailable images stay visible. Knowledge is chunked without discarding later text. Missing/unparsed source PDFs remain explicitly identified; this does not claim that a PDF was parsed.

A frozen `figma_design_jobs` packet joins the existing reference-clone, planned designed-email and chat-reference paths. RLS keeps packets/previews private. Stable consumer/revision keys suppress duplicate jobs; leases prevent concurrent execution and expired external writes become `unknown`, requiring reconciliation. The callback rechecks brand/reference access, file binding and hard email checks before storing two private previews and committing the linked GROS draft. It does not schedule or send mail. Text emails retain their existing letter path.

Deploy the application with `FIGMA_DESIGN_BACKEND=mcp`, a private `FIGMA_WORKER_SECRET` (at least 32 characters), and a bound Figma team (`FIGMA_PLAN_KEY` initially, then persisted workspace bindings). Run the worker on a persistent private volume with the already-authorized Figma OAuth state; one invocation claims at most one job:

```sh
node --import ./scripts/ts-register.mjs workers/figma-proof/serve.mjs
```

Configure `GROS_APP_URL` and `FIGMA_WORKER_SECRET` only in the trusted worker environment. On Node 24 in an environment that requires its approved HTTP proxy, add `--use-env-proxy`. An external scheduler/service must invoke or supervise the worker; this change does not provision paid hosting or silently start an unmanaged daemon. Fresh workers hydrate the immutable tenant/file binding from the server packet and still verify the Figma file's native tenant metadata before writing. Keep the private OAuth directory outside any artifact or Git repository.

Campaign sources are archived per job on References. An available saved original screenshot is uploaded from authenticated GROS storage; otherwise the board explicitly says that the original bitmap was unavailable and retains the measured source layout and digest. A flattened uploaded reference cannot be treated as already measured: chat attachment requests without a saved layout pause explicitly. Imported email designs with ready measured blueprints are supported. No browser capture is invoked by the Figma design path.

The production switch never falls back to the previous paid designer when a native job fails. Scratch content can compile locked blocks. Reference clones now require the complete original screenshot and a leased exact-composition planning stage; missing visuals or unsupported geometry block instead of producing a generic remix. Claude Code provides MCP transport; the exact prompt runs through the configured GROS AI planner, without silently connecting a separate paid Claude creative provider. The rejected earlier controlled remix is not evidence of exact cloning.

## Exact reference clone (owner correction, 16 December)

`figma-exact-reference-clone@2026-12-16.1` is registered in the editable prompt library and invoked through the versioned agent runtime by `plan-job.ts`. Its input includes the original full-length screenshot, every measured section, the complete brand workspace/archive and approved facts/offers. The provider is the configured GROS planner; this does not add a Claude creative provider or purchase API usage. No live creative call has been verified for this change.

Packet preparation performs no model call. The exclusive queue claim runs the planner once, validates and commits its native document under the live lease before returning it to the MCP worker. Saved documents skip another model call. A lost lease or unknown planning outcome pauses for reconciliation, rather than repeating a possibly billed call.

The prompt forbids omitted/merged/reordered sections, generic templates, inherited competitor claims, flattening the whole email, or replacing designed artwork with a random product image. Code protects section count/order/kind, canvas and outer spacing, section geometry and already-native slots/columns, with one pixel for measurement rounding. Desktop native rendering preserves measured section/row/column/text-slot boxes and blocks overflow. Flattened source artwork must be reconstructed visually into native parts; unsupported overlap, masking or artwork must return blocked. Geometry checks alone are not proof of visual likeness. A corrected live clone is still required before declaring this path visually verified.

## Staged clone runner

`serve.mjs` routes `cloneV2` jobs to the saved-source, planning, native, independent-review and export adapters. The standard Node loader imports these modules without a paid creative Claude turn. Provider keys remain in GROS. The worker's default job window is sixty minutes, bounded at two hours, with the existing forty-five-second lease heartbeat.

A confirmed server budget pause exits cleanly after the server releases its lease, preserving the same job and every receipt. Polling does not reclaim it without sufficient approved headroom. Other uncertain failures retain the reconciliation path. Native results can appear in GROS before readiness; actual independent review and G10 still decide acceptance. Mobile, generated-art and targeted visual repair acceptance remains subject to the live fixture, not the container build.

For a scoped fixture run, set `FIGMA_TARGET_JOB` to that existing job UUID. The runner claims only that job; it cannot drain unrelated workspace jobs. Leave it unset only for a deliberately activated general queue worker.
