import {
  setupReference,
  setupReferenceBrief
} from '@/features/campaign-workspace/setup-reference'
import 'server-only'
import { figmaBackendEnabled } from '@/features/figma-design/runtime'
import { readCloneRuntime } from '@/features/figma-design/clone-stage-store'
import { requestNativeDesign } from '@/features/figma-design/prepare'
import { resolveLocalTime } from '@/lib/local-time'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { runAi } from '@/features/ai/run'
import { aiSetup } from '@/features/ai/setup'
import { readReferenceOriginal } from '@/features/campaign-workspace/reference-layout'
import {
  liveDraftPusher,
  type PushProgress,
  type PushStep
} from '@/features/klaviyo-push/pusher'
import { liveSource } from '@/features/klaviyo-push/live'
import { readDraft } from '@/lib/providers/klaviyo/drafts'
import { draftCreationEnabled } from '@/features/gros/work-worker'
import { previewFooterTags } from '@/features/blocks/klaviyo-tags'
import { referenceCampaignSchema } from './campaign-contract'
import {
  campaignRpc,
  saveCampaignProgress,
  storeCampaignFile,
  type CampaignDb
} from './campaign-store'
import { replicaCheckpointSchema } from './contracts'
import { readReplicaSource, type ReplicaSource } from './source'
import { runCampaignReplica } from './run'
import { runV9Campaign } from './v9/campaign'
import { clientDesignCutover } from '@/features/client-design/config'
import { captureCrops, captureDesign, type CaptureDesign } from './capture'
import { schedulePreflight } from './campaign-checks'
import { replicaAgent, replicaRepairAgent } from './agent'
import {
  replicaProviderEnv,
  replicaProviderCall,
  replicaRepairNeedsVisuals
} from './provider'
import { renderedFidelityIssues } from './rendered-fidelity'
import { readDesignChoices } from '@/features/ai/design-models'
import { stepProviderEnv } from '@/features/ai/step-env'
import { inspectPhone, type PhoneInspection } from './inspect-run'
import {
  designerApplies,
  runDesignerStep,
  type DesignerShots,
  type DesignerStep
} from './designer/run'

/** Claude sees an overview and readable slices of the same source, in one call. */
async function addClaudeReferenceDetails(source: ReplicaSource) {
  const image = source.images[0]
  const layout = source.layout
  if (!image || !layout || layout.height <= 1600) return
  const height = Math.max(1200, Math.ceil(layout.height / 5))
  const boxes = Array.from(
    { length: Math.ceil(layout.height / height) },
    (_, i) => {
      const y = i * height
      return { y, height: Math.min(height, layout.height - y) }
    }
  )
  const crops = await captureCrops(
    Buffer.from(image.base64, 'base64'),
    layout.width,
    boxes
  )
  for (const [i, bytes] of crops.entries()) {
    source.images.push({
      mediaType: 'image/jpeg',
      base64: Buffer.from(bytes).toString('base64')
    })
    source.visualMap.push(
      `Visual ${i + 2}: detail from y=${boxes[i]!.y} of visual 1. Read the crops in order; they are parts of the same email.`
    )
  }
}

export async function runReferenceCampaign(
  db: CampaignDb,
  id: string | null,
  deps: {
    nativeDesign?: typeof requestNativeDesign
    capture?: CaptureDesign
    replicate?: typeof runCampaignReplica
    preflight?: typeof schedulePreflight
    inspect?: typeof inspectPhone
    /** DES-V2-001: one Designer v2 step, and its browser pictures. */
    design?: typeof runDesignerStep
    shots?: DesignerShots
  } = {}
) {
  const claim = await campaignRpc(db)('claim_reference_campaign', {
    campaign: id
  })
  if (claim.error || !claim.data) return
  const row = referenceCampaignSchema.parse(claim.data)
  const cp = { ...row.checkpoint }
  const save = (patch: Record<string, unknown>, release = false) =>
    saveCampaignProgress(db, row, { ...patch, checkpoint: cp }, release)
  const setup = setupReference(cp)
  const request = {
    source: 'library' as const,
    id: row.reference_id,
    title: setup?.title ?? 'Your campaign',
    brief:
      setupReferenceBrief(cp) ??
      'Rebuild the full selected reference composition for our brand using real products and brand DNA. Choose a suitable catalog product and truthful non-discount angle unless an approved offer is suitable.',
    plannedDate: row.edits?.date || setup?.date || null,
    ...(setup
      ? {
          selection: {
            productIds: setup.products.map((p) => p.id),
            offerCode: setup.offer?.code ?? null
          }
        }
      : {})
  }
  try {
    if (row.state === 'pulling_back') {
      const delivery = cp.delivery as PushProgress | undefined
      if (!delivery?.campaignId || !delivery.messageId)
        throw new Error('The saved Klaviyo campaign identity is unavailable.')
      const client = await liveSource(db).client(row.tenant_id)
      if (!client)
        throw new Error('Reconnect Klaviyo before checking the pullback.')
      const remote = await readDraft(client, delivery.messageId)
      if (!remote || remote.campaignId !== delivery.campaignId)
        throw new Error(
          'The campaign identity changed in Klaviyo. Review it there.'
        )
      if (remote.status === 'draft') {
        const done = await campaignRpc(db)('finish_reference_pullback', {
          campaign: row.id,
          lease: row.lease_token!,
          remote_campaign: delivery.campaignId,
          remote_message: delivery.messageId
        })
        if (done.error)
          throw new Error(
            'The campaign changed before pullback was saved. Reopen it to check the current state.'
          )
        return
      }
      if (remote.status !== 'scheduled')
        throw new Error(
          'This campaign is sending, sent, cancelled or changed. It cannot be reopened for editing.'
        )
      if (cp.pullbackStarted) {
        const checks = Number(cp.pullbackChecks ?? 0) + 1
        cp.pullbackChecks = checks
        await save(
          checks >= 6
            ? {
                state: 'unknown',
                progress: 'Pullback needs a status check',
                error:
                  'Klaviyo has not confirmed that the campaign is a draft. No second request was sent.'
              }
            : {
                progress:
                  'Waiting for Klaviyo to return this campaign to draft',
                available_at: new Date(Date.now() + 5000).toISOString()
              },
          true
        )
        return
      }
      if (!draftCreationEnabled() || !client.revertCampaign)
        throw new Error(
          'Klaviyo campaign changes are disabled. The scheduled campaign has not been changed.'
        )
      cp.pullbackStarted = true
      await save({ progress: 'Requesting pullback in Klaviyo' })
      await client.revertCampaign(delivery.campaignId)
      await save(
        {
          progress: 'Checking the campaign is a draft in Klaviyo',
          available_at: new Date(Date.now() + 5000).toISOString()
        },
        true
      )
      return
    }
    const designing = [
      'capturing',
      'generating',
      'repairing',
      'rendering'
    ].includes(row.state)
    const savedReplica = replicaCheckpointSchema.safeParse(cp.replica)
    if (
      designing &&
      !(row.state === 'rendering' && row.draft) &&
      clientDesignCutover()
    ) {
      if (cp.referenceEngine === 'client_claude') {
        await save({ available_at: 'infinity' }, true)
        return
      }
      await save(
        {
          state: savedReplica.data?.inFlight ? 'unknown' : 'failed',
          progress: 'Designs now build in your Claude account',
          error: 'Open the reference again to create a Claude design job.'
        },
        true
      )
      return
    }
    const settings =
      !cp.figmaJob &&
      (row.state === 'capturing' ||
        (designing && cp.referenceEngine === 'v9_html'))
        ? await readCloneRuntime(db, row.tenant_id)
        : null
    const v9Setting = settings?.referenceOutput === 'v9_html'
    const since = settings?.referenceV9?.enabledSince
    const v9ForNewCampaign =
      v9Setting &&
      (!since ||
        (!!row.created_at && Date.parse(row.created_at) >= Date.parse(since)))
    if (designing && (cp.referenceEngine === 'v9_html' || v9ForNewCampaign)) {
      await runV9Campaign(db, row, cp, settings?.referenceV9)
      return
    }
    // The previous HTML engine remains pinned for in-progress campaigns.
    const claudeHtml =
      savedReplica.data?.engine === 'claude_html' ||
      settings?.referenceOutput === 'claude_html' ||
      (v9Setting && !v9ForNewCampaign)
    const native =
      designing &&
      !claudeHtml &&
      !savedReplica.success &&
      !(row.state === 'rendering' && row.draft)
        ? (deps.nativeDesign ??
          ((await figmaBackendEnabled(db, row.tenant_id))
            ? requestNativeDesign
            : null))
        : null
    if (native) {
      const status = await native(
        db,
        {
          tenantId: row.tenant_id,
          actorId: row.actor_id,
          kind: 'reference_campaign',
          id: row.id,
          revision: row.revision
        },
        {
          referenceId: row.reference_id,
          subject: row.edits?.subject || undefined,
          preview: row.edits?.preview,
          ...(setup
            ? {
                campaignSetup: {
                  brief: setup.brief,
                  goal: setup.goal,
                  productIds: setup.products.map((product) => product.id),
                  offerCode: setup.offer?.code ?? null
                },
                sendAt: resolveLocalTime(
                  `${row.edits?.date || setup.date}T${row.edits?.time || setup.time}`,
                  row.timezone,
                  row.edits?.occurrence ?? setup.occurrence
                )
              }
            : {})
        }
      )
      if (status.kind === 'blocked') throw new Error(status.message)
      if (status.kind === 'waiting') {
        cp.figmaJob = status.job
        await save(
          {
            progress: status.message,
            available_at: new Date(Date.now() + 60000).toISOString()
          },
          true
        )
      }
      return
    }
    if (row.state === 'capturing') {
      const source = await readReplicaSource(db, row.tenant_id, row.id, request)
      const image = source.images[0]!
      const sourcePath = await storeCampaignFile(
        db,
        row,
        'reference.jpg',
        Buffer.from(image.base64, 'base64'),
        'image/jpeg'
      )
      await storeCampaignFile(
        db,
        row,
        'source.json',
        Buffer.from(JSON.stringify({ ...source, claudeHtml: !!claudeHtml })),
        'application/json'
      )
      cp.replica = replicaCheckpointSchema.parse({
        request,
        ...(claudeHtml ? { engine: 'claude_html' } : {}),
        digest: source.digest
      })
      await save(
        {
          source_path: sourcePath,
          state: 'generating',
          progress: 'Rebuilding the layout with your brand, products and copy'
        },
        true
      )
      return
    }
    if (['generating', 'repairing'].includes(row.state)) {
      if (!(await readReferenceOriginal(db, row.tenant_id, row.reference_id)))
        throw new Error(
          'This reference is no longer available. Choose another design.'
        )
      let progress = replicaCheckpointSchema.parse(cp.replica)
      if (claudeHtml && progress.claudeStarted && !progress.inFlight) {
        throw new Error(
          'Claude already attempted this HTML draft. Start a new design to run Claude again.'
        )
      }
      if (progress.inFlight) {
        await save(
          {
            state: 'unknown',
            progress: 'The design request was interrupted',
            error:
              'The model may have completed this request. It was not charged again automatically.'
          },
          true
        )
        return
      }
      const correction = !!progress.candidate
      const textCorrection =
        correction && !replicaRepairNeedsVisuals(progress.issues)
      const purpose = (correction ? replicaRepairAgent : replicaAgent).purpose
      // PHOTO-TAG-001: the admin's model and thinking level for this step
      // (AI page, Design models); else the deployment setting or default.
      const choice = claudeHtml
        ? null
        : (await readDesignChoices(db))[
            correction ? 'reference_repair' : 'reference_design'
          ]
      const env = claudeHtml
        ? { ...process.env, AI_V2_PROVIDER: 'anthropic' }
        : replicaProviderEnv(
            purpose,
            correction,
            process.env,
            choice?.source === 'admin' ? choice : undefined
          )
      const setup = aiSetup(purpose, env)
      if (!setup.ready || setup.provider === 'fake')
        throw new Error(
          'The design model is not connected yet. Ask your workspace administrator to check the AI connection.'
        )
      const cached = await db.storage
        .from('reference-campaigns')
        .download(`${row.tenant_id}/${row.id}/source.json`)
      if (cached.error || !cached.data)
        throw new Error(
          'The captured reference could not be reopened. Start this design again.'
        )
      const reference = JSON.parse(await cached.data.text()) as ReplicaSource
      // DES-V2-001: plan first, then build section by section.
      const designer = !claudeHtml && designerApplies(progress, reference)
      if (claudeHtml) {
        await addClaudeReferenceDetails(reference)
        progress = { ...progress, claudeStarted: true }
      }
      cp.replica = { ...progress, inFlight: true }
      cp.modelProvider = setup.provider
      cp.modelName = setup.model
      await save({
        progress: claudeHtml
          ? 'Claude is writing the complete HTML email'
          : row.state === 'repairing'
            ? 'Refining the layout after brand and email checks'
            : !designer
              ? 'Designing your email from the full reference'
              : progress.designer
                ? `Building sections (${progress.designer.built.length} of ${progress.designer.plan.sections.length} done)`
                : 'Planning your email section by section'
      })
      const ledger = new SupabaseBudgetLedger(db)
      const runInput = {
        tenant: row.tenant_id,
        chat: row.id,
        turn: `${row.id}:${row.revision}`,
        progress,
        reference
      }
      const runCtx = {
        ai: (call: Parameters<typeof runAi>[0]) =>
          runAi(replicaProviderCall(call, textCorrection, setup.provider), {
            ledger,
            env,
            // Full email generation/repair can exceed chat's timeout.
            // Every selected provider retains its metered reservation.
            timeoutMs: 240000
          }),
        memory: new SupabaseMemoryStore(db),
        log: new SupabaseRunLog(db),
        reasoning: choice?.reasoning ?? ('low' as const)
      }
      let result: Awaited<ReturnType<typeof runCampaignReplica>>
      if (designer) {
        const step: DesignerStep = await (deps.design ?? runDesignerStep)(
          db,
          runInput,
          {
            ...runCtx,
            shots: deps.shots ?? {
              sheet: async (html) => (await captureDesign(html, 600)).bytes,
              crops: captureCrops
            }
          }
        )
        if (step.kind === 'continue') {
          // Real progress (the plan, or more built sections) starts the
          // 16-claim count again; a wait or a shortening does not.
          const built = (v: typeof progress) =>
            v.designer ? v.designer.built.length : -1
          const progressMade = built(step.progress) > built(progress)
          cp.replica = step.progress
          if (step.retryAfterSeconds !== undefined) {
            const retries = Number(cp.providerRetries ?? 0)
            if (retries >= 2) {
              await save(
                {
                  state: 'failed',
                  progress: 'The design model is still busy',
                  error:
                    'The design model is busy right now. Your reference is saved; try again shortly.'
                },
                true
              )
              return
            }
            cp.providerRetries = retries + 1
          }
          await save(
            {
              progress: step.message,
              ...(progressMade ? { progressMade: true } : {}),
              ...(step.retryAfterSeconds !== undefined
                ? {
                    available_at: new Date(
                      Date.now() + Math.max(step.retryAfterSeconds, 10) * 1000
                    ).toISOString()
                  }
                : {})
            },
            true
          )
          return
        }
        // A stop keeps the sections already built (and paid for); the
        // owner's retry continues from them.
        if (step.kind === 'blocked' && step.progress) {
          progress = step.progress
          if (step.uncertain) cp.replica = { ...step.progress, inFlight: true }
        }
        result =
          step.kind === 'ready'
            ? {
                kind: 'ready',
                draft: step.design,
                limitations: step.limitations,
                progress: step.progress
              }
            : step
      } else
        result = await (deps.replicate ?? runCampaignReplica)(
          db,
          runInput,
          runCtx
        )
      if (result.kind === 'blocked') {
        if (
          !claudeHtml &&
          result.billing === 'none' &&
          result.settled === true &&
          !result.uncertain &&
          result.retryAfterSeconds !== undefined
        ) {
          const retries = Number(cp.providerRetries ?? 0)
          cp.replica = { ...progress, inFlight: false }
          if (retries < 2) {
            cp.providerRetries = retries + 1
            const delay = Math.max(
              result.retryAfterSeconds,
              10 * 2 ** retries + Math.floor(Math.random() * 4)
            )
            await save(
              {
                progress: 'The design model is busy. Retrying shortly…',
                available_at: new Date(Date.now() + delay * 1000).toISOString(),
                error: null
              },
              true
            )
            return
          }
          await save(
            {
              state: 'failed',
              progress: 'The design model is still busy',
              error:
                'The design model is busy right now. Your reference is saved; try again shortly.'
            },
            true
          )
          return
        }
        if (result.uncertain) {
          await save(
            {
              state: 'unknown',
              progress: 'The model did not return a complete design',
              error: result.message
            },
            true
          )
          return
        }
        cp.replica = { ...progress, inFlight: false }
        throw new Error(result.message)
      }
      if (result.kind === 'repair') {
        cp.replica = result.progress
        if (claudeHtml)
          throw new Error(
            'Claude’s HTML needs changes before it can be used. ' +
              result.progress.issues.slice(0, 3).join(' ')
          )
        await save(
          {
            state: 'repairing',
            progress: 'Refining the design after brand and email checks'
          },
          true
        )
        return
      }
      // Retain the candidate until the independent render inspector accepts it.
      cp.replica = result.progress ?? null
      cp.limitations = result.limitations
      await save(
        {
          state: 'rendering',
          draft: result.draft,
          progress: 'Rendering your previews and checking the phone version'
        },
        true
      )
      return
    }
    if (row.state === 'rendering') {
      if (!row.draft)
        throw new Error('The complete design is not available to render.')
      const html = previewFooterTags(row.draft.html, null)
      const capture = deps.capture ?? captureDesign
      const desktop = await capture(html)
      // The owner asked for the phone version only to be looked at.
      const phone = await capture(html, 375, { tiles: true })
      const progress = replicaCheckpointSchema.safeParse(cp.replica)
      // A render retry may clear its checkpoint. The cached reference remains
      // authoritative, so a failed measured design cannot become unscored.
      const cached = await db.storage
        .from('reference-campaigns')
        .download(`${row.tenant_id}/${row.id}/source.json`)
      if (cached.error || !cached.data)
        throw new Error(
          'The captured reference could not be read for layout checks. Retry the render.'
        )
      const source = JSON.parse(await cached.data.text()) as ReplicaSource & {
        claudeHtml?: boolean
      }
      const reviewHtml = claudeHtml || source.claudeHtml === true
      if (
        progress.success &&
        progress.data.digest &&
        source.digest !== progress.data.digest
      )
        throw new Error(
          'The reference changed before layout inspection. Reopen this design.'
        )
      // PHOTO-TAG-001: look at the finished phone version once per attempt.
      // An inspection interrupted mid-call is never repeated (it may have
      // been charged); the design is then unscored by the inspector.
      const attempt = progress.success ? progress.data.attempt : 1
      const prior = cp.inspection as
        { attempt?: number; inFlight?: boolean } | undefined
      let visual: PhoneInspection
      const inspectorChoice = reviewHtml
        ? null
        : (await readDesignChoices(db)).design_inspector
      const inspectorEnv = inspectorChoice
        ? stepProviderEnv('review', inspectorChoice, process.env)
        : null
      const inspectorSetup = inspectorEnv
        ? aiSetup('review', inspectorEnv)
        : null
      if (reviewHtml)
        visual = {
          state: 'unscored',
          reason: 'Claude HTML uses browser checks and owner review.',
          issues: []
        }
      else if (prior?.inFlight && prior.attempt === attempt)
        visual = {
          state: 'unscored',
          reason:
            'The last phone inspection was interrupted and was not repeated.',
          issues: []
        }
      else if (phone.width > 390)
        // Overflowing designs are corrected or refused below; never pay to
        // inspect one first.
        visual = {
          state: 'unscored',
          reason: 'The phone version overflows the screen.',
          issues: []
        }
      else if (
        !inspectorChoice ||
        !inspectorEnv ||
        !inspectorSetup?.ready ||
        inspectorSetup.provider === 'fake'
      )
        visual = {
          state: 'unscored',
          reason: 'The design inspector model is not connected.',
          issues: []
        }
      else {
        cp.inspection = { attempt, inFlight: true }
        await save({
          progress: 'Checking the phone version like a customer would'
        })
        const ledger = new SupabaseBudgetLedger(db)
        visual = await (deps.inspect ?? inspectPhone)(
          db,
          {
            tenantId: row.tenant_id,
            id: row.id,
            revision: row.revision,
            attempt,
            html: row.draft.html,
            brand: 'this store',
            candidate: progress.success ? progress.data.candidate : null,
            // DES-V2-001: compare side by side with the reference.
            reference: source.images[0] ?? null
          },
          phone,
          {
            ai: (call) =>
              runAi(call, { ledger, env: inspectorEnv, timeoutMs: 90000 }),
            memory: new SupabaseMemoryStore(db),
            log: new SupabaseRunLog(db),
            reasoning: inspectorChoice.reasoning
          }
        )
        cp.inspection = { attempt, inFlight: false, state: visual.state }
      }
      const visualQuality = {
        method: 'phone-inspector-v2',
        state: visual.state,
        issues: visual.issues,
        ...(visual.state === 'unscored' ? { reason: visual.reason } : {})
      }
      if (
        !source.layout &&
        visual.issues.length &&
        progress.success &&
        progress.data.candidate &&
        progress.data.attempt === 0
      ) {
        cp.quality = {
          method: 'rendered-geometry-v1',
          state: 'unscored',
          reason: 'This older reference capture has no section measurements.',
          visual: visualQuality
        }
        cp.replica = {
          ...progress.data,
          attempt: 1,
          inFlight: false,
          issues: visual.issues.map((issue) => issue.slice(0, 300))
        }
        await save(
          {
            state: 'repairing',
            draft: null,
            image_path: null,
            phone_path: null,
            progress: 'Correcting what the phone check found'
          },
          true
        )
        return
      }
      if (source.layout) {
        const geometry = renderedFidelityIssues(source.layout, desktop, phone)
        const issues = [...geometry, ...visual.issues]
        cp.quality = {
          method: 'rendered-geometry-v1',
          state: geometry.length ? 'needs_correction' : 'passed',
          issues: geometry,
          desktopWidth: desktop.width,
          phoneWidth: phone.width,
          visual: visualQuality
        }
        if (issues.length && reviewHtml) {
          cp.limitations = [
            ...((cp.limitations as string[] | undefined) ?? []),
            ...geometry.slice(0, 3)
          ]
        } else if (issues.length) {
          if (
            progress.success &&
            progress.data.candidate &&
            progress.data.attempt === 0
          ) {
            cp.replica = {
              ...progress.data,
              attempt: 1,
              inFlight: false,
              issues: issues.slice(0, 20).map((issue) => issue.slice(0, 300))
            }
            await save(
              {
                state: 'repairing',
                draft: null,
                image_path: null,
                phone_path: null,
                progress:
                  'Correcting sections after desktop and phone layout checks'
              },
              true
            )
            return
          }
          if (geometry.length)
            throw new Error(
              'The design still differs from the reference layout after its correction pass. ' +
                geometry.slice(0, 2).join(' ')
            )
        }
      } else {
        // Only sources actually captured before the inspector are unscored.
        cp.quality = {
          method: 'rendered-geometry-v1',
          state: 'unscored',
          reason: 'This older reference capture has no section measurements.',
          visual: visualQuality
        }
      }
      // After its one correction, what the inspector still sees is shown
      // to the owner with the design instead of failing it.
      if (visual.issues.length)
        cp.limitations = [
          ...((cp.limitations as string[] | undefined) ?? []),
          ...visual.issues
            .slice(0, 2)
            .map((issue) =>
              `Still noticed on the phone: ${issue}`.slice(0, 300)
            )
        ]
      if (phone.width > 390)
        throw new Error(
          'The design overflows the phone preview. Try rebuilding this design.'
        )
      cp.replica = null
      const image = await storeCampaignFile(
        db,
        row,
        'design.jpg',
        desktop.bytes,
        'image/jpeg'
      )
      const mobile = await storeCampaignFile(
        db,
        row,
        'phone.jpg',
        phone.bytes,
        'image/jpeg'
      )
      await save(
        {
          state: 'ready',
          image_path: image,
          phone_path: mobile,
          progress: 'Your design is ready'
        },
        true
      )
      return
    }
    if (row.state === 'pushing') {
      if (!draftCreationEnabled())
        throw new Error(
          'Klaviyo scheduling is disabled by the server write lock. Your design and send settings are saved.'
        )
      const { store, content } = await (deps.preflight ?? schedulePreflight)(
        db,
        row
      )
      let delivery = (cp.delivery ?? null) as PushProgress | null
      const pusher = liveDraftPusher({
        source: liveSource(db),
        store: {
          load: async () => delivery,
          save: async (_ref, step: PushStep) => {
            delivery = { ...(delivery ?? {}), ...step } as PushProgress
            cp.delivery = delivery
            await save({
              error: null,
              progress:
                'Preparing and checking your exact reviewed design in Klaviyo'
            })
          }
        },
        budgetMs: 30000
      })
      const result = await pusher.createDraft({
        tenantId: row.tenant_id,
        idempotencyKey: `reference-${row.id}`,
        name: `GROS · ${content.subject}`.slice(0, 120),
        subject: content.subject,
        preheader: content.preview,
        html: content.html,
        plannedSendAt: row.send_at!,
        audienceId: row.edits!.audience,
        excludedAudienceIds: setupReference(cp)?.audience.excluded,
        sample: store.sample,
        lease: { build: row.id, token: row.lease_token! },
        contentChecked: true
      })
      if (!result.ok) {
        if (['unavailable', 'rate_limited'].includes(result.code)) {
          await save(
            {
              progress:
                'Klaviyo is still preparing this campaign. Progress is saved.',
              available_at: new Date(
                Date.now() +
                  1000 *
                    Math.max(
                      5,
                      result.retryAfterSeconds ??
                        Math.min(300, 2 ** row.attempts)
                    )
              ).toISOString()
            },
            true
          )
          return
        }
        // Klaviyo itself said no, so nothing waits there under this audience.
        if (
          result.code === 'rejected' &&
          !result.reason &&
          cp.referenceEngine === 'client_claude' &&
          delivery &&
          !delivery.campaignId
        )
          cp.delivery = { ...delivery, audienceId: null }
        throw new Error(
          'Klaviyo could not prepare this campaign. Your saved design remains available; check the connection and campaign rules.'
        )
      }
      await save(
        {
          state: 'scheduling',
          progress: 'Confirming the date and time with Klaviyo'
        },
        true
      )
      return
    }
    if (row.state === 'scheduling') {
      const delivery = cp.delivery as PushProgress | undefined
      if (!delivery?.messageId || !delivery.campaignId)
        throw new Error('The Klaviyo campaign identity could not be verified.')
      const source = liveSource(db)
      const client = await source.client(row.tenant_id)
      if (!client) throw new Error('Reconnect Klaviyo to verify this campaign.')
      const remote = await readDraft(client, delivery.messageId)
      if (
        remote?.status === 'scheduled' &&
        remote.campaignId === delivery.campaignId &&
        Date.parse(remote.sendTime ?? '') === Date.parse(row.send_at!)
      ) {
        await save(
          { state: 'scheduled', progress: 'Scheduled in Klaviyo', error: null },
          true
        )
        return
      }
      if (cp.scheduleStarted) {
        cp.scheduleChecks = Number(cp.scheduleChecks ?? 0) + 1
        if (remote?.status === 'draft' && Number(cp.scheduleChecks) < 6) {
          await save(
            {
              progress: 'Waiting for Klaviyo to confirm the scheduled campaign',
              available_at: new Date(Date.now() + 5000).toISOString()
            },
            true
          )
          return
        }
        await save(
          {
            state: 'unknown',
            progress: 'Checking the schedule needs attention',
            error:
              'Klaviyo has not confirmed the selected send time. Check this campaign in Klaviyo before trying another schedule.'
          },
          true
        )
        return
      }
      if (!remote || remote.status !== 'draft')
        throw new Error(
          'This campaign changed in Klaviyo. Review its current state before scheduling.'
        )
      await (deps.preflight ?? schedulePreflight)(db, row)
      if (!client.scheduleMessage || !draftCreationEnabled())
        throw new Error(
          'Scheduling is unavailable for this Klaviyo connection.'
        )
      cp.scheduleStarted = true
      await save({
        progress: 'Submitting the confirmed future send time to Klaviyo'
      })
      await client.scheduleMessage(delivery.messageId, row.send_at!)
      // A successful POST is not confirmation: the next claim reads the saved
      // message and exact instant back. Never replay an uncertain schedule.
      await save(
        { progress: 'Waiting for Klaviyo to confirm the scheduled campaign' },
        true
      )
    }
  } catch (error) {
    const delivery = cp.delivery as PushProgress | undefined
    const uncertain =
      !!cp.scheduleStarted ||
      !!delivery?.campaignId ||
      (!!(cp.replica as { inFlight?: boolean } | undefined)?.inFlight &&
        !(
          error instanceof Error &&
          /replica still needs|could not finish|allowance/.test(error.message)
        ))
    // A Claude draft has no design retry: hand it back so the owner can fix
    // what stopped it and approve again.
    const again =
      !uncertain &&
      row.state === 'pushing' &&
      cp.referenceEngine === 'client_claude'
    await save(
      {
        state: uncertain ? 'unknown' : again ? 'ready' : 'failed',
        progress: uncertain
          ? 'Your campaign needs a status check'
          : 'Your design is saved for retry',
        error:
          error instanceof Error
            ? error.message.slice(0, 800)
            : 'This design could not finish. Retry from the same reference.'
      },
      true
    ).catch(() => undefined)
  }
}
