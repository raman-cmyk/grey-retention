import 'server-only'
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
} from '@/features/klaviyo/push/pusher'
import { liveSource } from '@/features/klaviyo/push/live'
import { readDraft } from '@/lib/providers/klaviyo/drafts'
import { draftCreationEnabled } from '@/features/gros/work-worker'
import { previewFooterTags } from '@/features/email/blocks/klaviyo-tags'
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
import { captureDesign, type CaptureDesign } from './capture'
import { schedulePreflight } from './campaign-checks'
import { replicaAgent, replicaRepairAgent } from './agent'
import {
  replicaProviderEnv,
  replicaProviderCall,
  replicaRepairNeedsVisuals
} from './provider'
import { renderedFidelityIssues } from './rendered-fidelity'

export async function runReferenceCampaign(
  db: CampaignDb,
  id: string | null,
  deps: {
    capture?: CaptureDesign
    replicate?: typeof runCampaignReplica
    preflight?: typeof schedulePreflight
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
  const request = {
    source: 'library' as const,
    id: row.reference_id,
    title: 'Your campaign',
    brief:
      'Rebuild the full selected reference composition for our brand using real products and brand DNA. Choose a suitable catalog product and truthful non-discount angle unless an approved offer is suitable.',
    plannedDate: row.edits?.date || null
  }
  try {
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
        Buffer.from(JSON.stringify(source)),
        'application/json'
      )
      cp.replica = replicaCheckpointSchema.parse({
        request,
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
      const progress = replicaCheckpointSchema.parse(cp.replica)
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
      const env = replicaProviderEnv(purpose, textCorrection)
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
      cp.replica = { ...progress, inFlight: true }
      cp.modelProvider = setup.provider
      cp.modelName = setup.model
      await save({
        progress:
          row.state === 'repairing'
            ? 'Refining the layout after brand and email checks'
            : 'Designing your email from the full reference'
      })
      const ledger = new SupabaseBudgetLedger(db)
      const result = await (deps.replicate ?? runCampaignReplica)(
        db,
        {
          tenant: row.tenant_id,
          chat: row.id,
          turn: `${row.id}:${row.revision}`,
          progress,
          reference
        },
        {
          ai: (call) =>
            runAi(replicaProviderCall(call, textCorrection, setup.provider), {
              ledger,
              env,
              // Full email generation/repair can exceed chat's timeout.
              // Every selected provider retains its metered reservation.
              timeoutMs: 240000
            }),
          memory: new SupabaseMemoryStore(db),
          log: new SupabaseRunLog(db)
        }
      )
      if (result.kind === 'blocked') {
        if (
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
          progress: 'Rendering your desktop and phone previews'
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
      const phone = await capture(html, 375)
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
      const source = JSON.parse(await cached.data.text()) as ReplicaSource
      if (
        progress.success &&
        progress.data.digest &&
        source.digest !== progress.data.digest
      )
        throw new Error(
          'The reference changed before layout inspection. Reopen this design.'
        )
      if (source.layout) {
        const issues = renderedFidelityIssues(source.layout, desktop, phone)
        cp.quality = {
          method: 'rendered-geometry-v1',
          state: issues.length ? 'needs_correction' : 'passed',
          issues,
          desktopWidth: desktop.width,
          phoneWidth: phone.width
        }
        if (issues.length) {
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
          throw new Error(
            'The design still differs from the reference layout after its correction pass. ' +
              issues.slice(0, 2).join(' ')
          )
        }
      } else {
        // Only sources actually captured before the inspector are unscored.
        cp.quality = {
          method: 'rendered-geometry-v1',
          state: 'unscored',
          reason: 'This older reference capture has no section measurements.'
        }
      }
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
    await save(
      {
        state: uncertain ? 'unknown' : 'failed',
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
