import 'server-only'
import { cloneAssetRecheckSchema } from './clone-asset-recheck'
import { resolveCloneMappingGaps } from './clone-mapping-resolutions'
import {
  readCloneDesignBudget,
  ensureCloneDesignBudget
} from './clone-design-budget'
import { recoverCloneAgent } from './clone-agent-recovery'
import { nativeCloneProofSchema } from './clone-native-proof'
import { cloneDesignProvider } from './clone-design-provider'
import { estimateCloneAgent } from './clone-agent-estimate'
import { mergeCloneMappings } from './clone-map-batches'
import { cloneTextGeometry } from './clone-text-geometry'
import { bindMeasuredAnalysis } from './clone-reference-validation'
import { measureClonePriceParts } from './clone-price-pixels'
import { cloneFontInventorySchema } from './clone-font-inventory'
import { preparedCloneSourceSchema } from './clone-source-runtime'
import { z } from 'zod'
import sharp from 'sharp'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import {
  runAgent,
  type AgentDefinition,
  type AiCall
} from '@/features/agents/runtime'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { runAi } from '@/features/ai/run'
import { brandArchiveSchema } from './archive'
import { workspaceSchema } from './workspace'
import { brandVisualAssets } from './visual-assets'
import type { FigmaJob } from './jobs'
import { CloneStageStore, readCloneRuntime } from './clone-stage-store'
import { hydrated, latestCloneMeasurements } from './clone-runtime-source'
import { canonicalCloneElements } from './clone-canonical'
import { measuredMappingSchema, measuredCopySchema } from './clone-plan-schema'
import {
  measuredSlotMapper,
  measuredCopyFitter,
  type ClonePlanInput
} from './clone-plan-agents'
import {
  checkMeasuredMapping,
  checkMeasuredCopy,
  cloneImageRoles
} from './clone-plan-checks'
import { currentCloneFacts } from './clone-current-facts'
import { nativeCloneTextSpecs } from './clone-copy-specs'
import { nativeInkFitSchema } from './clone-native-text'
import { imageDigest } from './clone-quality'
import {
  cloneFontProbes,
  calibratedCloneFonts,
  calibratedCloneFontSchema
} from './clone-font-calibration'
import { measuredFigmaDesigner } from './clone-designer-agent'
import { validateNativeSectionPlan } from './clone-native-build'
import { measuredCloneBackdrop } from './clone-backdrop'
import { cloneAssetMetadata } from './clone-asset-metadata'
import { flagMeasuredClone } from './clone-flag'
import { validateMeasuredAnalysis } from './clone-reference-validation'
import { inspectedAssetsSchema } from './clone-inspected-assets'
export { inspectedAssetsSchema } from './clone-inspected-assets'
export const clonePlanningCommands = [
  z.strictObject({
    action: z.literal('font-inventory'),
    job: z.uuid(),
    lease: z.uuid(),
    fileKey: z.string().regex(/^[a-zA-Z0-9]{10,100}$/),
    fonts: cloneFontInventorySchema
  }),
  z.strictObject({
    action: z.literal('flag'),
    job: z.uuid(),
    lease: z.uuid(),
    stage: z.enum(['map', 'copy']),
    mapRound: z.int().min(0).max(3),
    round: z.int().min(0).max(3)
  }),
  z.strictObject({
    action: z.literal('design'),
    job: z.uuid(),
    lease: z.uuid(),
    mapRound: z.int().min(0).max(3),
    round: z.int().min(0).max(3),
    sectionId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
  }),
  z.strictObject({
    action: z.literal('fonts'),
    job: z.uuid(),
    lease: z.uuid(),
    mapRound: z.int().min(0).max(3)
  }),
  z.strictObject({
    action: z.literal('font-probes'),
    job: z.uuid(),
    lease: z.uuid(),
    mapRound: z.int().min(0).max(3),
    receipts: z.array(nativeInkFitSchema).max(1500)
  }),
  z.strictObject({
    action: z.literal('map'),
    job: z.uuid(),
    lease: z.uuid(),
    round: z.int().min(0).max(3),
    batch: z.int().min(0).max(99).optional(),
    preflight: z.boolean().optional()
  }),
  z.strictObject({
    action: z.literal('copy'),
    job: z.uuid(),
    lease: z.uuid(),
    mapRound: z.int().min(0).max(3),
    round: z.int().min(0).max(3)
  }),
  z.strictObject({
    action: z.literal('fit'),
    job: z.uuid(),
    lease: z.uuid(),
    mapRound: z.int().min(0).max(3),
    round: z.int().min(0).max(3),
    receipts: z.array(nativeInkFitSchema).max(1000)
  })
] as const
const command = z.discriminatedUnion('action', clonePlanningCommands)
export async function runClonePlanning(
  db: SupabaseClient<Database>,
  job: FigmaJob,
  store: CloneStageStore,
  raw: unknown
) {
  const input = command.parse(raw),
    config = await readCloneRuntime(db, job.tenant_id)
  if (!config || job.consumer_kind !== 'reference_campaign')
    throw Error('clone_runtime_not_enabled_for_reference')
  const brandWorkspace = workspaceSchema.parse(job.request.workspace)
  if (input.action === 'font-inventory') {
    const binding = z
      .object({ fileKey: z.string() })
      .parse(job.request.workspaceBinding)
    if (
      input.fileKey !== binding.fileKey ||
      input.fonts.some((f) => !brandWorkspace.fonts.includes(f.family))
    )
      throw Error('clone_font_inventory_wrong_brand')
    return store.run(
      'font-inventory',
      { fileKey: input.fileKey, fonts: input.fonts },
      cloneFontInventorySchema,
      async () => input.fonts
    )
  }
  const availableFonts = await store.read(
    'font-inventory',
    cloneFontInventorySchema
  )
  const { data: measured, suffix } = await latestCloneMeasurements(store),
    sections = await hydrated(job, measured),
    prepared = await Promise.all(
      sections.map((s) =>
        store.read('source-ready:' + s.id + suffix, preparedCloneSourceSchema)
      )
    ),
    analyses = prepared.map((p, i) => {
      sections[i].measurement = p.measurement
      return p.analysis
    }),
    textGeometry = await Promise.all(
      sections.map((s, i) => cloneTextGeometry(s, analyses[i]))
    ),
    reboundAnalyses = textGeometry.map(
      (s, i) => bindMeasuredAnalysis(analyses[i], s).analysis
    ),
    priceMeasurements = await Promise.all(
      textGeometry.map((s, i) =>
        measureClonePriceParts(s.png, s.measurement, reboundAnalyses[i])
      )
    ),
    elements = sections.flatMap((s, i) => {
      s.measurement = priceMeasurements[i]
      analyses[i] = reboundAnalyses[i]
      if (validateMeasuredAnalysis(analyses[i], s).status !== 'analysed')
        throw Error('clone_reference_needs_remeasurement:' + s.id)
      return canonicalCloneElements(s, analyses[i])
    }),
    backdrops = await Promise.all(
      sections.map((s) => measuredCloneBackdrop(s.png))
    ),
    archive = brandArchiveSchema.parse(job.request.archive),
    workspace = workspaceSchema.parse(job.request.workspace),
    current = await currentCloneFacts(db, job, config),
    memory = new SupabaseMemoryStore(db),
    ledger = new SupabaseBudgetLedger(db),
    provider = cloneDesignProvider(job.request)
  const mapperData = (data: ClonePlanInput): ClonePlanInput =>
    provider === 'anthropic'
      ? // Mapping has all section positions in SOURCE_OVERVIEW and the exact
        // section crop. The full-length image is repeated in every prior call.
        { ...data, images: data.images.slice(1) }
      : data
  const mapTransport: (call: Parameters<AiCall>[0]) => Parameters<AiCall>[0] = (
    call
  ) => {
    const { ANALYSIS, LOCKED_ASSIGNMENTS, PREVIOUS, FAILED_GATES, ...stable } =
      JSON.parse(call.request.user)
    const [section, ...assetSheets] = call.request.images ?? []
    return {
      ...call,
      request: {
        ...call.request,
        user: JSON.stringify({
          ANALYSIS,
          LOCKED_ASSIGNMENTS,
          PREVIOUS,
          FAILED_GATES
        }),
        images: section ? [section] : [],
        claudeSharedContext: {
          text: JSON.stringify({ workspace: job.tenant_id, ...stable }),
          images: assetSheets
        }
      }
    }
  }
  const ask = async <T>(
    key: string,
    definition: AgentDefinition<ClonePlanInput, T>,
    data: ClonePlanInput
  ) => {
    const edit = await memory.promptEdit(definition.name)
    const identity = { version: definition.version, promptEdit: edit, data }
    const saved = await store.matching(key, identity, definition.output)
    if (saved) return saved
    const isMapping = definition.name === measuredSlotMapper.name
    const preparation =
      provider === 'anthropic' &&
      (isMapping || definition.name === measuredCopyFitter.name)
        ? true
        : undefined
    const scopedData = isMapping ? mapperData(data) : data
    // Construction already receives approved, measured text, owned images,
    // colour, links and shapes. The full Brand Book belongs in mapping/copy.
    const selectedDefinition =
      provider === 'anthropic' && definition.name === measuredFigmaDesigner.name
        ? {
            ...definition,
            usesBrandBook: false,
            reasoningEffort: 'medium' as const
          }
        : definition
    const ceiling = await estimateCloneAgent(
      selectedDefinition,
      scopedData,
      {
        tenantId: job.tenant_id,
        industry: null,
        callerKey: 'clone-preflight',
        memory
      },
      provider,
      preparation,
      preparation && isMapping ? mapTransport : undefined
    )
    await ensureCloneDesignBudget(db, job, ceiling.estimateMicro)
    const callKey = (stage: string) => 'clone:' + job.id + ':' + stage
    const execute = async (stage: string) => {
      const r = await runAgent(selectedDefinition, scopedData, {
        tenantId: job.tenant_id,
        industry: null,
        callerKey: callKey(stage),
        memory: {
          rulesFor: (i) => memory.rulesFor(i),
          brandBook: (id) => memory.brandBook(id),
          promptEdit: async (id) =>
            id === definition.name ? edit : memory.promptEdit(id)
        },
        log: new SupabaseRunLog(db),
        ai: (call) =>
          runAi(
            {
              ...(preparation && isMapping ? mapTransport(call) : call),
              budgetGroup: { kind: 'reference-email', id: job.consumer_id }
            },
            {
              ledger,
              env: { ...process.env, AI_V2_PROVIDER: provider },
              claudePreparation: preparation,
              timeoutMs: definition.purpose === 'plan' ? 240000 : 120000
            }
          )
      })
      if (!r.ok) throw Error('clone_model_unresolved:' + r.code)
      if (r.provider !== provider) throw Error('clone_design_provider_mismatch')
      return r.output
    }
    const recoveryKey = key + ':compact'
    return store.run(
      key,
      identity,
      definition.output,
      () => execute(key),
      () =>
        recoverCloneAgent(
          db,
          job,
          definition,
          callKey(key),
          provider,
          () => execute(key),
          preparation && isMapping
            ? () =>
                store.run(
                  recoveryKey,
                  { ...identity, compact: scopedData },
                  definition.output,
                  () => execute(recoveryKey),
                  () =>
                    recoverCloneAgent(
                      db,
                      job,
                      definition,
                      callKey(recoveryKey),
                      provider,
                      () => execute(recoveryKey)
                    )
                )
            : undefined
        )
    )
  }
  const needsPhotography = elements.some((e) =>
    [
      'lifestyle_photo',
      'scene_artwork',
      'styled_product_tile',
      'texture_background'
    ].includes(e.role)
  )
  const inspectionArchive = {
    ...archive,
    assets: archive.assets.filter(
      (a) =>
        a.active && (needsPhotography || ['cutout', 'logo'].includes(a.kind))
    )
  }
  const visuals =
    input.action === 'map'
      ? await store.run(
          'asset-inspection',
          { assets: inspectionArchive.assets, hosts: job.request.assetHosts },
          inspectedAssetsSchema,
          async () =>
            inspectedAssetsSchema.parse(
              await brandVisualAssets(
                inspectionArchive,
                z.array(z.string()).parse(job.request.assetHosts ?? []),
                undefined,
                cloneAssetMetadata
              )
            )
        )
      : await store.read('asset-inspection', inspectedAssetsSchema)
  const rechecked =
    (await store.latest('asset-rechecks', cloneAssetRecheckSchema)) ?? []
  const common = {
    elements,
    sections,
    archive,
    workspace,
    facts: current.facts,
    socialUrls: current.socialUrls,
    availableFonts,
    assetMetadata: Object.fromEntries([
      ...visuals.flatMap((v) =>
        v.assets
          .filter((a) => a.available && a.metadata)
          .map((a) => [a.url, a.metadata!])
      ),
      ...rechecked
        .filter((a) => a.available && a.metadata)
        .map((a) => [a.url, a.metadata!])
    ])
  }
  if (input.action === 'map') {
    const sourcePng = await sharp(
        Buffer.from(
          z.object({ base64: z.string() }).parse(job.request.referenceImage)
            .base64,
          'base64'
        )
      )
        .png()
        .toBuffer(),
      previous = input.round
        ? await store.read('map:' + (input.round - 1), measuredMappingSchema)
        : null,
      feedback = previous
        ? checkMeasuredMapping({ ...common, mapping: previous })
        : [],
      batch = input.batch === undefined ? null : sections[input.batch]
    if (input.batch !== undefined && !batch)
      throw Error('clone_map_unknown_batch')
    if (!batch) {
      const batches = await Promise.all(
        sections.map((_, i) =>
          store.completed(
            'map:' + input.round + ':batch:' + i + ':v2',
            measuredMappingSchema
          )
        )
      )
      if (batches.some((b) => !b))
        return {
          batchCount: sections.length,
          pending: batches.flatMap((b, i) => (b ? [] : [i]))
        }
      const assembled = mergeCloneMappings(
        sections.map((s) => s.index),
        batches as z.infer<typeof measuredMappingSchema>[]
      )
      const resolution = resolveCloneMappingGaps({
          ...common,
          mapping: assembled
        }),
        mapping = resolution.mapping
      if (previous) {
        const failed = new Set(feedback.map((f) => f.sectionIndex))
        for (const s of previous.sections)
          if (
            !failed.has(s.reference_index) &&
            JSON.stringify(
              previous.slots.filter(
                (x) => x.section_index === s.reference_index
              )
            ) !==
              JSON.stringify(
                mapping.slots.filter(
                  (x) => x.section_index === s.reference_index
                )
              )
          )
            throw Error('clone_repair_changed_passing_section')
      }
      await store.run(
        'map:' + input.round,
        {
          version: measuredSlotMapper.version,
          batches,
          effectiveMapping: mapping
        },
        measuredMappingSchema,
        async () => mapping
      )
      return {
        output: mapping,
        resolvedGaps: resolution.resolved,
        problems: checkMeasuredMapping({ ...common, mapping })
      }
    }
    const locked = []
    for (let i = 0; i < input.batch!; i++)
      locked.push(
        await store.read(
          'map:' + input.round + ':batch:' + i + ':v2',
          measuredMappingSchema
        )
      )
    const data: ClonePlanInput = {
      data: {
        ANALYSIS: sections
          .filter((s) => s.index === batch.index)
          .map((s) => {
            const i = sections.findIndex((x) => x.id === s.id)
            return {
              section_index: s.index,
              section_id: s.id,
              purpose: analyses[i].purpose,
              background: analyses[i].background,
              edges: analyses[i].edges,
              elements: elements
                .filter((e) => e.sectionIndex === s.index)
                .map((e) => ({
                  id: e.id,
                  sectionIndex: e.sectionIndex,
                  box: e.box,
                  role: e.role,
                  cornerStyle: e.cornerStyle,
                  fill: e.fill,
                  paintOrder: e.paintOrder,
                  rotation: e.rotation,
                  fontSize: e.fontSize,
                  colours: e.colours,
                  shapeIds: e.shapeIds,
                  text: e.text
                    ? {
                        ...e.text,
                        runs: e.text.runs.map((r) => ({
                          text: r.text,
                          font_category: r.font_category,
                          weight: r.weight,
                          italic: r.italic,
                          colour: r.colour
                        }))
                      }
                    : null
                })),
              scene_briefs: analyses[i].scene_briefs,
              distinctive_details: analyses[i].distinctive_details,
              measured_background_hex: backdrops[i],
              measured_shape_palette: [
                ...new Set(
                  elements
                    .filter(
                      (e) =>
                        e.sectionIndex === s.index &&
                        !cloneImageRoles.has(e.role)
                    )
                    .flatMap((e) =>
                      e.shapeIds.flatMap((id) => {
                        const p = s.measurement.shapes.find((p) => p.id === id)
                        return p
                          ? [
                              p.colour,
                              ...(p.gradient?.stops.map((x) => x.colour) ?? [])
                            ]
                          : []
                      })
                    )
                )
              ]
            }
          }),
        SOURCE_OVERVIEW: {
          sections: sections.map((s, i) => ({
            index: s.index,
            id: s.id,
            purpose: analyses[i].purpose,
            productPositions: elements
              .filter(
                (e) => e.sectionIndex === s.index && e.role === 'product_cutout'
              )
              .map((e) => e.id)
          })),
          evidence: current.facts.evidence
        },
        LOCKED_ASSIGNMENTS: locked.map((m) => ({
          products: m.products,
          slots: m.slots
        })),
        ASSET_SHEETS: visuals.map((v) =>
          v.assets.map((a) => ({
            asset_id: inspectionArchive.assets.find(
              (asset) => asset.url === a.url
            )?.id,
            column: a.column,
            row: a.row,
            available: a.available
          }))
        ),
        ASSET_META: inspectionArchive.assets.map((a) => ({
          asset_id: a.id,
          kind: a.kind,
          label: a.label,
          url: a.url,
          product_id: a.details.productId,
          width: a.details.width,
          height: a.details.height
        })),
        BRAND: {
          name: workspace.name,
          site: workspace.site,
          colors: workspace.colors,
          fonts: workspace.fonts,
          available_fonts: availableFonts
        },
        OFFERS: {
          products: current.products,
          offer: current.facts.offer,
          approvedClaims: current.approvedClaims,
          socialUrls: current.socialUrls
        },
        CATEGORY_MAP: config.categories,
        PREVIOUS: previous,
        FAILED_GATES: feedback
      },
      images: [
        { mediaType: 'image/png', base64: sourcePng.toString('base64') },
        { mediaType: 'image/png', base64: batch.png.toString('base64') },
        ...visuals.map((v) => v.image)
      ]
    }
    if (input.preflight) {
      const estimate = await estimateCloneAgent(
          measuredSlotMapper,
          data,
          {
            tenantId: job.tenant_id,
            industry: null,
            callerKey: 'clone-map-preflight',
            memory
          },
          provider,
          provider === 'anthropic' ? true : undefined,
          provider === 'anthropic' ? mapTransport : undefined
        ),
        budget = await readCloneDesignBudget(db, job)
      return {
        ...estimate,
        budget,
        canReserve: estimate.estimateMicro <= budget.remainingMicro
      }
    }
    const mapping = await ask(
      'map:' + input.round + ':batch:' + input.batch + ':v2',
      measuredSlotMapper,
      data
    )
    mergeCloneMappings([batch.index], [mapping])
    return { batchComplete: true, batchCount: sections.length }
  }
  const mapping = await store.read(
      'map:' + input.mapRound,
      measuredMappingSchema
    ),
    mapProblems = checkMeasuredMapping({ ...common, mapping })
  if (input.action === 'flag' && input.stage === 'map')
    return flagMeasuredClone(db, job, mapProblems, sections)
  if (mapProblems.length) throw Error('clone_map_gates_failed')
  if (input.action === 'fonts')
    return { probes: cloneFontProbes(elements, mapping, sections) }
  if (input.action === 'font-probes') {
    const probes = cloneFontProbes(elements, mapping, sections),
      metrics = calibratedCloneFonts(probes, input.receipts)
    await store.run(
      'font-metrics:' + input.mapRound,
      { probes, receipts: input.receipts },
      z.array(calibratedCloneFontSchema),
      async () => metrics
    )
    return { calibrated: metrics.length }
  }
  const calibrated = await store.read(
    'font-metrics:' + input.mapRound,
    z.array(calibratedCloneFontSchema)
  )
  const copy =
    input.action === 'copy'
      ? await ask(
          'copy:' + input.mapRound + ':' + input.round,
          measuredCopyFitter,
          {
            data: {
              TEXT_SLOTS: elements
                .filter(
                  (e) =>
                    e.text &&
                    !cloneImageRoles.has(e.role) &&
                    mapping.sections.some(
                      (s) => s.reference_index === e.sectionIndex && s.kept
                    )
                )
                .map((e) => ({
                  ...e,
                  calibrated_runs: calibrated.filter(
                    (f) =>
                      f.sectionIndex === e.sectionIndex && f.elementId === e.id
                  ),
                  line_height_px: e.box.height / e.text!.line_count
                })),
              FONT_MAP: mapping.font_map,
              STORY: mapping.sections,
              OFFERS_AND_PRODUCTS: {
                offers: mapping.offers,
                products: mapping.products,
                current: {
                  products: current.products,
                  offer: current.facts.offer,
                  approvedClaims: current.approvedClaims,
                  socialUrls: current.socialUrls
                }
              },
              BRIEF: job.request.exactInputs ?? null,
              PREVIOUS: input.round
                ? await store.read(
                    'copy:' + input.mapRound + ':' + (input.round - 1),
                    measuredCopySchema
                  )
                : null,
              MEASURE_TEXT_FEEDBACK: input.round
                ? await store.read(
                    'fit:' + input.mapRound + ':' + (input.round - 1),
                    z.array(nativeInkFitSchema)
                  )
                : []
            },
            images: []
          }
        )
      : await store.read(
          'copy:' + input.mapRound + ':' + input.round,
          measuredCopySchema
        )
  const problems = checkMeasuredCopy({
      copy,
      mapping,
      elements,
      sections,
      facts: current.facts
    }),
    specs = nativeCloneTextSpecs(elements, mapping, copy, calibrated)
  if (input.action === 'flag') {
    const fits = await store.read(
      'fit:' + input.mapRound + ':' + input.round,
      z.array(nativeInkFitSchema)
    )
    return flagMeasuredClone(
      db,
      job,
      [
        ...problems,
        ...fits
          .filter((f) => !f.fits)
          .map((f) => ({
            gate: 'G5',
            sectionIndex: f.sectionIndex,
            elementIds: [f.id],
            reason: f.reason,
            step: 'COPY_FITTER' as const
          }))
      ],
      sections
    )
  }
  if (input.action === 'design') {
    if (problems.length) throw Error('clone_copy_gates_failed')
    const fits = await store.read(
      'fit:' + input.mapRound + ':' + input.round,
      z.array(nativeInkFitSchema)
    )
    if (fits.length !== specs.length || fits.some((f) => !f.fits))
      throw Error('clone_native_text_fit_required')
    const section = sections.find((s) => s.id === input.sectionId)
    if (!section) throw Error('clone_unknown_section')
    const local = elements.filter((e) => e.sectionIndex === section.index),
      allowedLinks = [
        ...new Set([
          workspace.site,
          ...current.socialUrls,
          ...current.products.map((p) => p.url).filter((u): u is string => !!u)
        ])
      ]
    const plan = await ask(
      'design:' + input.mapRound + ':' + input.round + ':' + section.id,
      measuredFigmaDesigner,
      {
        data: {
          section_index: section.index,
          ANALYSIS: {
            purpose: analyses[section.index].purpose,
            background: analyses[section.index].background,
            edges: analyses[section.index].edges,
            distinctive_details: analyses[section.index].distinctive_details,
            unsupported: analyses[section.index].unsupported
          },
          ELEMENTS: local.map((e) => ({
            id: e.id,
            box: e.box,
            role: e.role,
            cornerStyle: e.cornerStyle,
            fill: e.fill,
            paintOrder: e.paintOrder,
            rotation: e.rotation,
            shapeIds: e.shapeIds,
            liveText: !!e.text
          })),
          MAPPING: {
            ...mapping,
            sections: mapping.sections.filter(
              (s) => s.reference_index === section.index
            ),
            slots: mapping.slots.filter(
              (s) => s.section_index === section.index
            ),
            products: mapping.products.filter(
              (p) => p.section_index === section.index
            ),
            font_map: mapping.font_map.filter(
              (f) => f.section_index === section.index
            ),
            icons: mapping.icons.filter(
              (i) => i.section_index === section.index
            ),
            generation_requests: mapping.generation_requests.filter(
              (r) => r.section_index === section.index
            ),
            gaps: mapping.gaps.filter((g) => g.section_index === section.index)
          },
          MEASURED_TEXT: specs.filter((s) => s.sectionIndex === section.index),
          FIT_RECEIPTS: fits.filter((f) => f.sectionIndex === section.index),
          OWNED_LINKS: allowedLinks
        },
        images: [
          { mediaType: 'image/png', base64: section.png.toString('base64') }
        ]
      }
    )
    validateNativeSectionPlan(plan, local, section, mapping, allowedLinks)
    const proof = nativeCloneProofSchema.parse({
      sectionId: section.id,
      index: section.index,
      box: section.box,
      sourceDigest: section.measurement.source_digest,
      elements: local,
      plan,
      specs: specs.filter((s) => s.sectionIndex === section.index),
      fits: fits.filter((f) => f.sectionIndex === section.index),
      distinctiveDetails: analyses[section.index].distinctive_details,
      backgroundReference: backdrops[section.index]
    })
    await store.run(
      'native-proof:' + input.mapRound + ':' + input.round + ':' + section.id,
      proof,
      nativeCloneProofSchema,
      async () => proof
    )
    return {
      section: { ...section, png: undefined },
      plan,
      elements: local,
      specs: specs.filter((s) => s.sectionIndex === section.index),
      fits: fits.filter((f) => f.sectionIndex === section.index),
      mapping,
      allowedLinks,
      analysis: analyses[section.index],
      assetMetadata: common.assetMetadata,
      backgroundReference: backdrops[section.index]
    }
  }
  if (input.action === 'fit') {
    if (input.receipts.length !== specs.length)
      throw Error('clone_native_fit_coverage')
    for (const s of specs) {
      const fits = input.receipts.filter(
        (r) => r.id === s.id && r.sectionIndex === s.sectionIndex
      )
      if (
        fits.length !== 1 ||
        fits[0].textDigest !== imageDigest(Buffer.from(s.text)) ||
        fits[0].fontDigest !==
          imageDigest(Buffer.from(JSON.stringify(s.runs.map((r) => r.font)))) ||
        JSON.stringify(fits[0].box) !== JSON.stringify(s.box)
      )
        throw Error('clone_native_fit_receipt_mismatch')
    }
    await store.run(
      'fit:' + input.mapRound + ':' + input.round,
      { specs, receipts: input.receipts },
      z.array(nativeInkFitSchema),
      async () => input.receipts
    )
    return {
      stored: true,
      pass: !problems.length && input.receipts.every((r) => r.fits),
      problems,
      failed: input.receipts.filter((r) => !r.fits)
    }
  }
  if (input.round) {
    const previous = await store.read(
        'copy:' + input.mapRound + ':' + (input.round - 1),
        measuredCopySchema
      ),
      fits = await store.read(
        'fit:' + input.mapRound + ':' + (input.round - 1),
        z.array(nativeInkFitSchema)
      )
    const previousProblems = checkMeasuredCopy({
      copy: previous,
      mapping,
      elements,
      sections,
      facts: current.facts
    })
    for (const p of previous.copy)
      if (
        !previousProblems.some(
          (f) =>
            f.sectionIndex === p.section_index &&
            f.elementIds.includes(p.element_id)
        ) &&
        fits.some(
          (f) =>
            f.sectionIndex === p.section_index &&
            f.id === p.element_id &&
            f.fits
        ) &&
        JSON.stringify(
          copy.copy.find(
            (c) =>
              c.section_index === p.section_index &&
              c.element_id === p.element_id
          )?.runs
        ) !== JSON.stringify(p.runs)
      )
        throw Error('clone_copy_changed_passing_text')
  }
  return { output: copy, problems, specs }
}
