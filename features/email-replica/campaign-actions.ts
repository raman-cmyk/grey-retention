'use server'
import { rulesToWrite } from '@/features/brand-rules/store'
import { rulesAsData } from '@/features/brand-rules/words'
import {
  cloneDesignBudgetPauseSchema,
  cloneBudgetPauseMessage
} from '@/features/figma-design/clone-budget-schema'
import {
  ownMessageOf,
  setupReference
} from '@/features/campaign-workspace/setup-reference'
import { ownLinksIn } from '@/features/letter/own-links'
import { setupTable } from '@/features/campaign-workspace/setup-store'
import { setupInputSchema } from '@/features/campaign-workspace/setup-contract'
import { clientDesignCutover } from '@/features/client-design/config'
import { figmaTable } from '@/features/figma-design/jobs'
import { nativeFigmaResultLink } from '@/features/figma-design/clone-result-link'
import { CloneStageStore } from '@/features/figma-design/clone-stage-store'
import { nativeCloneEvidenceSchema } from '@/features/figma-design/clone-native-evidence'
import {
  cloneGateReportSchema,
  type CloneGateReport
} from '@/features/figma-design/clone-gate-report'
import { createHash } from 'node:crypto'
import { after } from 'next/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { resolveRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { chatAi } from '@/features/ai/chat'
import { fits } from '@/features/ai/chat-rules'
import { readReferenceOriginal } from '@/features/campaign-workspace/reference-layout'
import { originalPreviewHtml } from '@/features/inbox/original-preview-html'
import { previewFooterTags } from '@/features/blocks/klaviyo-tags'
import { draftCreationEnabled } from '@/features/gros/work-worker'
import {
  campaignCopyPosition,
  campaignCopyText,
  campaignEditSchema,
  campaignIsActive,
  canAcceptClientDraft,
  canRetryCampaignGeneration,
  deliveryProgress,
  sendInstant,
  v9DesignBudgetStopped,
  type CampaignEdits
} from './campaign-contract'
import {
  campaignRpc,
  campaignTable,
  ownReferenceCampaign,
  type CampaignDb
} from './campaign-store'
import { runReferenceCampaign } from './campaign-worker'
import { verifiedV9Draft } from './v9/campaign'
import { campaignDownloadName, editedCampaign } from './campaign-content'
import {
  draftRevisionInstructions,
  draftRevisionOutput,
  draftRevisionPromptVersion,
  referenceCopyInstructions,
  referenceCopyOutput,
  referenceCopyPromptVersion
} from './copy-prompt'
import { readDraftRevision, type DraftRevision } from './draft-revision'
import { proposePictureSwap } from './picture-swap'
import { campaignPictures } from './campaign-pictures'
import { designChatContext } from './design-chat-context'
import {
  campaignCopyFields,
  campaignSectionLocations
} from './campaign-sections'
import { campaignAudiences, checkCampaignContent } from './campaign-checks'
import {
  campaignHtmlPreview,
  campaignLinkContexts,
  type CampaignLinkContexts
} from './campaign-preview'

function kick(id: string) {
  after(async () => {
    const db = createServiceClient()
    if (!db) return
    const until = Date.now() + 280000
    for (let step = 0; step < 5; step++) {
      const read = await campaignTable(db)
        .select('state,lease_until,available_at')
        .eq('id', id)
        .maybeSingle()
      if (
        read.error ||
        !read.data ||
        !campaignIsActive(read.data.state) ||
        read.data.available_at === 'infinity' ||
        Date.parse(read.data.available_at) > Date.now() ||
        (read.data.lease_until &&
          Date.parse(read.data.lease_until) > Date.now())
      )
        return
      const allowance = ['generating', 'repairing'].includes(read.data.state)
        ? 270000
        : 65000
      if (Date.now() + allowance > until) return
      await runReferenceCampaign(db, id)
    }
  })
}
async function session() {
  const context = await resolveRequestContext('client')
  if (!context || context.kind !== 'client')
    throw new Error('Sign in to continue this campaign.')
  if (context.tenantRole !== 'owner')
    throw new Error(
      'Only the workspace owner can create and schedule campaigns.'
    )
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    throw new Error('Sign in to your workspace to create this campaign.')
  return { context, db }
}
async function view(db: CampaignDb, tenant: string, actor: string, id: string) {
  const row = await ownReferenceCampaign(db, tenant, actor, id)
  const source = createServiceClient() ?? db
  const setup = setupReference(row.checkpoint)
  const [original, audiences, brand, setupRecord] = await Promise.all([
    readReferenceOriginal(source, tenant, row.reference_id).catch(() => null),
    campaignAudiences(db, tenant),
    row.draft
      ? db
          .from('brand_profiles')
          .select('domain,brand_name')
          .eq('tenant_id', tenant)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    setup
      ? setupTable(db)
          .select('input')
          .eq('tenant_id', tenant)
          .eq('actor_id', actor)
          .eq('id', setup.id)
          .maybeSingle()
      : null
  ])
  const sign = async (path: string | null, native = false) => {
    const figmaJob =
      typeof row.checkpoint.figmaJob === 'string'
        ? z.uuid().safeParse(row.checkpoint.figmaJob).data
        : undefined
    const prefix =
      native && figmaJob ? `${tenant}/${figmaJob}/` : `${tenant}/${id}/`
    if (!path || !path.startsWith(prefix)) return null
    return (
      (
        await source.storage
          .from(native && figmaJob ? 'figma-designs' : 'reference-campaigns')
          .createSignedUrl(path, 600)
      ).data?.signedUrl ?? null
    )
  }
  const [referenceImage, recordedImage, recordedPhone] = await Promise.all([
    sign(original || row.checkpoint.v9Image === true ? row.source_path : null),
    sign(row.image_path, !!row.checkpoint.figmaJob),
    sign(row.phone_path, !!row.checkpoint.figmaJob)
  ])
  let image = recordedImage,
    phone = recordedPhone,
    figmaUrl = nativeFigmaResultLink(row.checkpoint.figma)
  let clonePlanGates: CloneGateReport = [],
    cloneBudgetPaused = false
  if (typeof row.checkpoint.figmaJob === 'string') {
    const gates = await figmaTable(source)
      .select(
        'id,state,clonePlanGates:request->clonePlanGates,cloneBudgetPause:request->cloneBudgetPause'
      )
      .eq('id', row.checkpoint.figmaJob)
      .eq('tenant_id', tenant)
      .eq('actor_id', actor)
      .eq('consumer_kind', 'reference_campaign')
      .eq('consumer_id', row.id)
      .eq('consumer_revision', row.revision)
      .maybeSingle()
    if (!gates.error)
      clonePlanGates =
        cloneGateReportSchema.safeParse(gates.data?.clonePlanGates).data ?? []
    cloneBudgetPaused =
      gates.data?.state === 'queued' &&
      cloneDesignBudgetPauseSchema.safeParse(gates.data?.cloneBudgetPause)
        .success
    if (gates.data?.id) {
      const native = await new CloneStageStore(source, {
        id: gates.data.id,
        lease_token: null
      }).latest('native-evidence', nativeCloneEvidenceSchema)
      if (native) {
        image ??= await sign(native.desktopPath, true)
        phone ??= await sign(native.phonePath, true)
        figmaUrl = native.figma.url
      }
    }
  }
  const edits: CampaignEdits = row.edits ?? {
    subject: row.draft?.subject ?? '',
    preview: row.draft?.preview ?? '',
    links: (row.draft?.links ?? []).map((url) => ({ from: url, to: url })),
    date: setup?.date ?? '',
    time: setup?.time ?? '10:00',
    audience:
      setup?.audience.id ?? (audiences.length === 1 ? audiences[0]!.id : ''),
    ...(setup?.occurrence ? { occurrence: setup.occurrence } : {})
  }
  const preview: { html?: string; linkContexts?: CampaignLinkContexts } = {}
  if (row.draft) {
    preview.linkContexts = campaignLinkContexts(row.draft)
    const domain = brand.data?.domain
    if (domain) {
      try {
        const site = domain.startsWith('https://')
          ? domain
          : `https://${domain}`
        preview.html = campaignHtmlPreview(
          row.draft,
          edits,
          site,
          brand.data?.brand_name ?? null,
          ownLinksIn(ownMessageOf(setup))
        )
      } catch {
        // Invalid/stale saved edits never prevent recovery of the draft.
      }
    }
    preview.html ??= originalPreviewHtml(
      previewFooterTags(row.draft.html, brand.data?.brand_name ?? null)
    )
  }
  const v9BudgetStopped = v9DesignBudgetStopped(row)
  const audienceRules = setupInputSchema.safeParse(setupRecord?.data?.input)
    .data?.conversation?.answers.audienceRules
  const delivery = deliveryProgress(row)
  return {
    ...preview,
    id: row.id,
    revision: row.revision,
    state: row.state,
    progress: cloneBudgetPaused
      ? cloneBudgetPauseMessage
      : v9BudgetStopped
        ? 'Stopped at the design allowance'
        : row.progress,
    error: v9BudgetStopped
      ? 'The next step could not fit within the available allowance. Your completed work is saved.'
      : row.error,
    ...(clonePlanGates.length ? { clonePlanGates } : {}),
    ...(cloneBudgetPaused ? { cloneBudgetPaused: true } : {}),
    ...(figmaUrl ? { figmaUrl } : {}),
    timezone: row.timezone,
    edits,
    hasDesignEdits:
      row.checkpoint.referenceEngine !== 'v9_html' &&
      !!(
        row.edits?.copy?.length ||
        row.edits?.sections?.length ||
        row.edits?.links.some(({ from, to }) => from !== to)
      ),
    reference: {
      id: row.reference_id,
      title: original?.subject ?? 'Selected design',
      brand: original?.brand ?? null,
      date: original?.receivedAt ?? null,
      html: original ? originalPreviewHtml(original.html) : null,
      image: referenceImage
    },
    image,
    phone,
    audiences,
    ...(setup ? { plannedAudience: setup.audience } : {}),
    ...(audienceRules ? { audienceRules } : {}),
    ready: !!row.draft,
    ...(row.draft ? { draftKey: designKey(row.draft.html) } : {}),
    title: setup?.title ?? row.draft?.subject ?? original?.subject ?? null,
    journey:
      setupRecord?.data?.input.mode === 'single'
        ? ('send' as const)
        : setupRecord?.data?.input.mode === 'steal' ||
            row.checkpoint.referenceEngine === 'client_claude'
          ? ('steal' as const)
          : null,
    ...(row.checkpoint.referenceEngine === 'client_claude'
      ? { clientClaudeJobId: row.id }
      : {}),
    ...(['v9_html', 'client_claude'].includes(
      String(row.checkpoint.referenceEngine)
    )
      ? { mobileOnly: true }
      : {}),
    sectionLocations: row.draft ? campaignSectionLocations(row.draft.html) : [],
    copyFields:
      row.draft && row.state === 'ready'
        ? campaignCopyFields(row.draft.html)
        : [],
    sendAt: row.send_at,
    ...(delivery ? { delivery } : {}),
    schedulingEnabled:
      draftCreationEnabled() && row.checkpoint.referenceEngine !== 'v9_html',
    ...(draftCreationEnabled() ? {} : { klaviyoLocked: true }),
    canRetryGeneration: canRetryCampaignGeneration(row),
    ...(canAcceptClientDraft(row) ? { canAcceptDraft: true } : {}),
    ...(canAcceptClientDraft(row) || row.checkpoint.ownerAccepted === true
      ? { unverified: true }
      : {}),
    canPullBack:
      row.state === 'scheduled' ||
      (row.state === 'unknown' &&
        (row.checkpoint.pullbackStarted === true ||
          (row.checkpoint.scheduleStarted !== true &&
            (row.checkpoint.delivery as { state?: string } | undefined)
              ?.state === 'drafted'))),
    // PHOTO-TAG-001: what the phone check still noticed after the correction.
    notes: Array.isArray(row.checkpoint.limitations)
      ? (row.checkpoint.limitations as unknown[])
          .filter(
            (v): v is string =>
              typeof v === 'string' &&
              (row.checkpoint.referenceEngine === 'v9_html' ||
                v.startsWith('Still noticed on the phone'))
          )
          .slice(0, 3)
      : [],
    klaviyoUrl:
      typeof (row.checkpoint.delivery as { campaignId?: unknown } | undefined)
        ?.campaignId === 'string'
        ? `https://www.klaviyo.com/campaign/${encodeURIComponent((row.checkpoint.delivery as { campaignId: string }).campaignId)}/wizard`
        : null
  }
}
/** Tells the pop-up when a design was replaced, so old text is not reused. */
const designKey = (html: string) =>
  createHash('sha256').update(html).digest('hex').slice(0, 16)
export type ReferenceCampaignView = Awaited<ReturnType<typeof view>>
const failure = (e: unknown) => ({
  error:
    e instanceof Error
      ? e.message
      : 'The campaign could not be loaded. Try again.'
})
/** The finished email as the HTML that Klaviyo would receive: real links,
 * Klaviyo tags kept. Uses the owner's current (maybe unsaved) edits when
 * they are valid, else the saved edits, else the checked design as is.
 * V9 exports the exact reviewed content after checking its current catalog.
 * Read-only: nothing is saved, scheduled or sent. */
export async function downloadReferenceCampaign(input: unknown) {
  try {
    const { context, db } = await session()
    const x = z
      .object({ id: z.uuid(), edits: campaignEditSchema.optional() })
      .strict()
      .parse(input)
    const row = await ownReferenceCampaign(
      db,
      context.tenantId,
      context.userId,
      x.id
    )
    if (!row.draft || campaignIsActive(row.state))
      throw new Error('Wait for the design to finish before downloading.')
    if (row.checkpoint.referenceEngine === 'v9_html') {
      const worker = createServiceClient()
      if (!worker)
        throw new Error(
          'Product verification is unavailable. Try downloading again.'
        )
      const verified = await verifiedV9Draft(worker, row)
      return {
        download: {
          html: verified.html,
          filename: campaignDownloadName(verified.subject)
        }
      }
    }
    const brand = await db
      .from('brand_profiles')
      .select('domain')
      .eq('tenant_id', context.tenantId)
      .maybeSingle()
    const domain = brand.data?.domain
    const site = domain
      ? domain.startsWith('https://')
        ? domain
        : `https://${domain}`
      : null
    let content: { html: string; subject: string } = row.draft
    for (const edits of [x.edits, row.edits]) {
      if (!edits || !site) continue
      try {
        content = editedCampaign(
          row.draft,
          edits,
          site,
          ownLinksIn(ownMessageOf(setupReference(row.checkpoint)))
        )
        break
      } catch {
        // Unfinished link edits fall back to the last valid version.
      }
    }
    return {
      download: {
        html: content.html,
        filename: campaignDownloadName(content.subject)
      }
    }
  } catch (e) {
    return failure(e)
  }
}
export async function startReferenceCampaign(input: unknown) {
  try {
    const { context, db } = await session()
    const value = z
      .object({ reference: z.uuid(), request: z.uuid() })
      .strict()
      .parse(input)
    // Validate the selected source before creating any job or spending AI.
    if (
      !(await readReferenceOriginal(
        createServiceClient() ?? db,
        context.tenantId,
        value.reference
      ))
    )
      throw new Error(
        'This design is hidden, removed or unavailable. Choose another email from Competitors.'
      )
    const r = await campaignRpc(db)('begin_client_design_campaign', {
      t: context.tenantId,
      reference: value.reference,
      request: value.request
    })
    if (r.error || typeof r.data !== 'string')
      throw new Error(
        r.error?.code === '23514'
          ? 'Wait a minute before starting another design.'
          : 'This campaign could not be saved. Retry from the selected email.'
      )
    kick(r.data)
    return {
      campaign: await view(db, context.tenantId, context.userId, r.data)
    }
  } catch (e) {
    return failure(e)
  }
}
export async function getReferenceCampaign(id: unknown) {
  try {
    const { context, db } = await session(),
      key = z.uuid().parse(id)
    const row = await ownReferenceCampaign(
      db,
      context.tenantId,
      context.userId,
      key
    )
    if (
      campaignIsActive(row.state) &&
      row.available_at !== 'infinity' &&
      (!row.lease_until || Date.parse(row.lease_until) < Date.now())
    )
      kick(row.id)
    return { campaign: await view(db, context.tenantId, context.userId, key) }
  } catch (e) {
    return failure(e)
  }
}
export async function saveReferenceCampaign(input: unknown) {
  try {
    const { context, db } = await session()
    const x = z
      .object({
        id: z.uuid(),
        revision: z.number().int().positive(),
        edits: campaignEditSchema
      })
      .strict()
      .parse(input)
    const row = await ownReferenceCampaign(
      db,
      context.tenantId,
      context.userId,
      x.id
    )
    if (row.revision !== x.revision || row.state !== 'ready')
      throw new Error('This design changed. Reopen it before saving.')
    await checkCampaignContent(db, { ...row, edits: x.edits }, true)
    const r = await campaignRpc(db)('edit_reference_campaign', {
      t: context.tenantId,
      campaign: x.id,
      expected: x.revision,
      input: x.edits
    })
    if (r.error)
      throw new Error(
        'This design changed or could not be saved. Reopen it to review the latest version.'
      )
    revalidatePath('/plan')
    return { campaign: await view(db, context.tenantId, context.userId, x.id) }
  } catch (e) {
    return failure(e)
  }
}

export async function suggestReferenceCampaignCopy(input: unknown) {
  try {
    const { context, db } = await session()
    const { id, revision, position, instruction } = z
      .strictObject({
        id: z.uuid(),
        revision: z.number().int().positive(),
        position: campaignCopyPosition,
        instruction: z.string().trim().min(1).max(400)
      })
      .parse(input)
    const row = await ownReferenceCampaign(
      db,
      context.tenantId,
      context.userId,
      id
    )
    if (!row.draft || row.state !== 'ready' || row.revision !== revision)
      throw new Error(
        'The draft changed. Reopen it before requesting a rewrite.'
      )
    const field = campaignCopyFields(row.draft.html)[position]
    if (!field) throw new Error('Choose a line from this draft.')
    const service = createServiceClient()
    if (!service)
      throw new Error('GROS is unavailable. You can edit the line directly.')
    const current =
      row.edits?.copy?.find((edit) => edit.position === position)?.text ??
      field.text
    const answer = z.strictObject({ text: campaignCopyText })
    const result = await chatAi(
      {
        tenantId: context.tenantId,
        purpose: 'copy',
        callerKey: `reference-copy:${id}`,
        budgetGroup: { kind: 'reference-email', id },
        request: {
          prompt: {
            key: 'reference-copy-rewrite',
            version: referenceCopyPromptVersion
          },
          system: referenceCopyInstructions,
          user: JSON.stringify({
            kind: field.kind,
            current,
            instruction,
            owner_rules: rulesAsData(await rulesToWrite(db, context.tenantId))
          }),
          maxOutputTokens: 2500,
          temperature: 0.4,
          reasoningEffort: 'low',
          responseKind: 'json',
          schema: referenceCopyOutput
        }
      },
      {
        ledger: new SupabaseBudgetLedger(service),
        timeoutMs: 40_000,
        check: fits(answer)
      }
    )
    if (!result.ok && result.code === 'cap_reached')
      throw new Error(
        'This design reached its AI limit, or your GROS credits ran out. You can edit the line directly.'
      )
    const suggestion = answer.safeParse(result.ok ? result.content : null)
    if (!suggestion.success)
      throw new Error(
        'GROS could not produce a rewrite. You can edit the line directly.'
      )
    return { suggestion: suggestion.data.text }
  } catch (e) {
    return failure(e)
  }
}

export async function suggestReferenceDraftRevision(input: unknown) {
  try {
    const { context, db } = await session()
    const { id, revision, instruction, history } = z
      .strictObject({
        id: z.uuid(),
        revision: z.number().int().positive(),
        instruction: z.string().trim().min(1).max(400),
        history: z
          .array(
            z.strictObject({
              role: z.enum(['user', 'assistant']),
              text: z.string().max(600)
            })
          )
          .max(8)
      })
      .parse(input)
    const row = await ownReferenceCampaign(
      db,
      context.tenantId,
      context.userId,
      id
    )
    if (!row.draft || row.state !== 'ready' || row.revision !== revision)
      throw new Error(
        'Open the latest editable draft before requesting a change.'
      )
    const draft = row.draft
    const service = createServiceClient()
    if (!service)
      throw new Error('GROS is unavailable. You can edit the copy directly.')
    const saved = new Map(
      row.edits?.copy?.map(({ position, text }) => [position, text])
    )
    const lines = campaignCopyFields(row.draft.html).map((line) => ({
      ...line,
      text: saved.get(line.position) ?? line.text
    }))
    // The owner's own workspace reads; the service client only meters.
    const brandContext = await designChatContext(db, context.tenantId, row)
    // What he sees now: the design with the changes he already applied.
    const applied = new Map(
      row.edits?.images?.map((image) => [image.position, image])
    )
    const pictures = campaignPictures(draft.html).map((picture) => {
      const now = applied.get(picture.position)
      return now ? { ...picture, src: now.to, alt: now.alt } : picture
    })
    const positions = new Set(lines.map(({ position }) => position))
    const result = await chatAi(
      {
        tenantId: context.tenantId,
        purpose: 'copy',
        callerKey: `reference-draft-revision:${id}`,
        budgetGroup: { kind: 'reference-email', id },
        request: {
          prompt: {
            key: 'reference-draft-revision',
            version: draftRevisionPromptVersion
          },
          system: draftRevisionInstructions,
          user: JSON.stringify({
            instruction,
            history,
            subject: row.edits?.subject ?? draft.subject,
            preview: row.edits?.preview ?? draft.preview,
            lines,
            pictures: pictures.map(({ alt, above, below }) => ({
              alt,
              above,
              below
            })),
            ...brandContext
          }),
          // Thinking, and a whole-email rewrite (up to 80 lines) as JSON.
          maxOutputTokens: 14000,
          temperature: 0.35,
          reasoningEffort: 'medium',
          responseKind: 'json',
          schema: draftRevisionOutput
        }
      },
      {
        ledger: new SupabaseBudgetLedger(service),
        timeoutMs: 80_000,
        // An unreadable answer is GROS's problem, not his words: it is
        // asked again before he hears about it.
        check: (content) =>
          readDraftRevision(content, positions)
            ? null
            : 'reply, changes or next did not fit the schema, or a position is not one of lines'
      }
    )
    const limit =
      'This design reached its AI limit, or your GROS credits ran out. You can edit the copy directly.'
    const suggestion = result.ok
      ? readDraftRevision(result.content, positions)
      : null
    if (!result.ok && result.code === 'cap_reached') throw new Error(limit)
    if (!suggestion)
      throw new Error(
        'GROS did not get an answer from the AI just now. Your email is unchanged. Your message is still in the box, so you can send it again.'
      )
    const { next, ...rest } = suggestion
    if (next !== 'picture')
      return { draftRevision: { ...rest, next } satisfies DraftRevision }
    const swap = await proposePictureSwap(db, service, {
      tenant: context.tenantId,
      campaign: id,
      reference: row.reference_id,
      instruction,
      history,
      inEmail: pictures
    }).catch(() => ({ failed: 'unavailable' as const }))
    if ('failed' in swap) {
      const reason =
        swap.failed === 'cap_reached'
          ? limit
          : 'GROS could not look at your photos just now, so the picture stays as it is. Send your message again to retry.'
      // The words he asked for in the same message are not lost.
      if (!rest.changes.length) throw new Error(reason)
      return {
        draftRevision: {
          reply: reason,
          changes: rest.changes,
          next: null
        } satisfies DraftRevision
      }
    }
    return {
      draftRevision: {
        reply: (rest.changes.length
          ? `${rest.reply} ${swap.reply}`
          : swap.reply
        ).slice(0, 600),
        changes: rest.changes,
        pictures: swap.pictures,
        next: null
      } satisfies DraftRevision
    }
  } catch (e) {
    return failure(e)
  }
}

export async function scheduleReferenceCampaign(input: unknown) {
  try {
    const { context, db } = await session()
    const x = z
      .object({
        id: z.uuid(),
        revision: z.number().int().positive(),
        confirmed: z.literal(true)
      })
      .strict()
      .parse(input)
    if (!draftCreationEnabled())
      throw new Error(
        'Klaviyo scheduling is not enabled for this workspace. Your design can still be saved.'
      )
    const row = await ownReferenceCampaign(
      db,
      context.tenantId,
      context.userId,
      x.id
    )
    if (row.revision !== x.revision || row.state !== 'ready' || !row.edits)
      throw new Error('Save and review the latest design before scheduling.')
    const instant = sendInstant(row.edits, row.timezone)
    await checkCampaignContent(db, row)
    const r = await campaignRpc(db)('queue_reference_campaign', {
      t: context.tenantId,
      campaign: x.id,
      expected: x.revision,
      instant,
      confirmed: true
    })
    if (r.error)
      throw new Error(
        r.error.code === '23514'
          ? 'That date is occupied, or the audience and time need review. Choose another date.'
          : 'The campaign changed. Reopen it before scheduling.'
      )
    kick(x.id)
    revalidatePath('/plan')
    return { campaign: await view(db, context.tenantId, context.userId, x.id) }
  } catch (e) {
    return failure(e)
  }
}

export async function retryReferenceCampaign(input: unknown) {
  try {
    const { context, db } = await session()
    const x = z
      .object({
        id: z.uuid(),
        revision: z.number().int().positive(),
        confirmNewAttempt: z.literal(true).optional()
      })
      .strict()
      .parse(input)
    const row = await ownReferenceCampaign(
      db,
      context.tenantId,
      context.userId,
      x.id
    )
    if (
      clientDesignCutover() &&
      row.checkpoint.referenceEngine !== 'client_claude' &&
      !row.draft
    )
      throw new Error(
        'Open Steal this design from the reference to create a Claude job.'
      )
    if (
      !canRetryCampaignGeneration(row) ||
      (row.state === 'unknown' && x.confirmNewAttempt !== true)
    )
      throw new Error('Check the saved campaign status before retrying.')
    const r = await campaignRpc(db)(
      row.checkpoint.referenceEngine === 'client_claude'
        ? 'retry_client_design_campaign'
        : 'retry_reference_campaign',
      {
        t: context.tenantId,
        campaign: x.id,
        expected: x.revision
      }
    )
    if (r.error)
      throw new Error('This campaign needs a status check before retrying.')
    kick(x.id)
    return { campaign: await view(db, context.tenantId, context.userId, x.id) }
  } catch (e) {
    return failure(e)
  }
}

/** The owner takes a saved Claude draft as it is. Nothing is sent. */
export async function acceptClientDesign(input: unknown) {
  try {
    const { context, db } = await session()
    const x = z
      .strictObject({ id: z.uuid(), revision: z.number().int().positive() })
      .parse(input)
    const row = await ownReferenceCampaign(
      db,
      context.tenantId,
      context.userId,
      x.id
    )
    if (row.revision !== x.revision || !canAcceptClientDraft(row))
      throw new Error(
        'This draft changed. Reopen it to see the latest version.'
      )
    const r = await campaignRpc(db)('accept_client_design', {
      t: context.tenantId,
      campaign: x.id,
      expected: x.revision
    })
    if (r.error)
      throw new Error(
        'This draft changed. Reopen it to see the latest version.'
      )
    revalidatePath('/plan')
    return { campaign: await view(db, context.tenantId, context.userId, x.id) }
  } catch (e) {
    return failure(e)
  }
}

/** An owner intent; editing remains locked until a worker reads back DRAFT. */
export async function pullBackReferenceCampaign(input: unknown) {
  try {
    const { context, db } = await session()
    const x = z
      .object({
        id: z.uuid(),
        revision: z.number().int().positive(),
        confirmed: z.literal(true)
      })
      .strict()
      .parse(input)
    const r = await campaignRpc(db)('queue_reference_pullback', {
      t: context.tenantId,
      campaign: x.id,
      expected: x.revision,
      confirmed: true
    })
    if (r.error)
      throw new Error(
        'This campaign changed or cannot be pulled back. Reopen it before trying again.'
      )
    kick(x.id)
    revalidatePath('/plan')
    return { campaign: await view(db, context.tenantId, context.userId, x.id) }
  } catch (e) {
    return failure(e)
  }
}
