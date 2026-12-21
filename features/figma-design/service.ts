import 'server-only'
import { assertReferenceScreenshot } from './clone-images'
import { blueprintSchema } from '@/features/email/design-engine/blueprint'
import { planClaimedExactJob } from './plan-job'
import { readCloneRuntime } from './clone-stage-store'
import { requireCloneAcceptance } from './clone-acceptance'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/database.types'
import {
  figmaRpc,
  figmaTable,
  figmaJobSchema,
  figmaReceiptSchema
} from './jobs'
import { workerBrandContext } from './prepare'
import { ownStoreSource } from '@/features/brand/onboarding/store-source'
import { SupabaseOfferSource } from '@/features/plan/offers/source'
import { hardProblems } from '@/features/email/build/hard-checks'
import { readReferenceOriginal } from '@/features/campaign-workspace/reference-layout'
export const nativeReportSchema = z
  .object({
    job: z.uuid(),
    lease: z.uuid(),
    outcome: z.enum(['ready', 'failed', 'unknown']),
    receipt: figmaReceiptSchema.optional(),
    binding: z
      .object({
        fileKey: z.string(),
        planKey: z.string(),
        pages: z.array(z.object({ id: z.string(), name: z.string() })),
        archiveRevision: z.string().optional()
      })
      .optional(),
    previews: z
      .array(
        z.object({
          mediaType: z.enum(['image/png', 'image/jpeg']),
          base64: z.string().max(2500000)
        })
      )
      .max(2)
      .optional(),
    error: z.string().max(400).optional()
  })
  .strict()
export async function claimNativeDesign(
  db: SupabaseClient<Database>,
  wanted?: string
) {
  z.uuid().optional().parse(wanted)
  const r = await figmaRpc(db)(
    'claim_figma_design',
    wanted ? { job: wanted } : {}
  )
  if (r.error) throw new Error('Figma job claim failed')
  if (!r.data) return null
  const job = figmaJobSchema.parse(r.data)
  try {
    if (
      job.request.intent === 'exact-clone' &&
      (await readCloneRuntime(db, job.tenant_id))
    ) {
      await workerBrandContext(db, job.tenant_id, job.actor_id)
      return { ...job, request: { ...job.request, cloneV2: true } }
    }
    return await planClaimedExactJob(db, job)
  } catch (error) {
    const diagnosis =
      error instanceof Error &&
      /^(Exact clone blocked:|Exact reference planning failed:|Brand visual |exact_clone_)/.test(
        error.message
      )
        ? error.message.slice(0, 400)
        : 'Exact reference reconstruction could not finish. Inspect its saved planner run before retrying; no generic remix was created.'
    await figmaRpc(db)('finish_figma_design', {
      job: job.id,
      lease: job.lease_token ?? undefined,
      outcome: 'unknown',
      output: {
        error: diagnosis
      }
    })
    throw new Error('Exact reference reconstruction needs review')
  }
}
export async function acceptNativeDesign(
  db: SupabaseClient<Database>,
  raw: unknown
) {
  const input = nativeReportSchema.parse(raw)
  const r = await figmaTable(db).select('*').eq('id', input.job).maybeSingle()
  if (r.error || !r.data) throw new Error('Figma job unavailable')
  const job = figmaJobSchema.parse(r.data)
  if (job.state === 'ready') {
    const recorded = figmaReceiptSchema.parse(job.result)
    if (
      input.outcome !== 'ready' ||
      !input.receipt ||
      JSON.stringify(recorded.draft) !== JSON.stringify(input.receipt.draft) ||
      JSON.stringify(recorded.figma) !== JSON.stringify(input.receipt.figma)
    )
      throw new Error('Completed Figma result changed')
    return { job, alreadyRecorded: true }
  }
  if (
    job.state !== 'leased' ||
    job.lease_token !== input.lease ||
    !job.lease_until ||
    Date.parse(job.lease_until) <= Date.now()
  )
    throw new Error('Figma job lease changed')
  await workerBrandContext(db, job.tenant_id, job.actor_id)
  if (input.outcome === 'ready') {
    if (job.request.intent === 'exact-clone') {
      const original = z
        .object({ base64: z.string().min(1).max(2000000) })
        .parse(job.request.referenceImage)
      const source = z
        .object({ source: blueprintSchema })
        .parse(job.request.swap).source
      await assertReferenceScreenshot(
        Buffer.from(original.base64, 'base64'),
        source
      )
    }
    if (
      !input.receipt ||
      !input.binding ||
      !input.previews ||
      input.previews.length !== 2
    )
      throw new Error('Native Figma receipt and both previews required')
    const receipt = figmaReceiptSchema.parse(input.receipt)
    await requireCloneAcceptance(db, job, receipt, input.previews)
    if (receipt.figma.fileKey !== input.binding.fileKey)
      throw new Error('Wrong Figma file receipt')
    if (
      job.consumer_kind === 'reference_campaign' &&
      typeof job.request.referenceId === 'string' &&
      !(await readReferenceOriginal(db, job.tenant_id, job.request.referenceId))
    )
      throw new Error('The reference is no longer available')
    const [store, offers] = await Promise.all([
      ownStoreSource(db).read(job.tenant_id),
      new SupabaseOfferSource(db).offers(job.tenant_id)
    ])
    if (!offers || store.sample)
      throw new Error('Real brand facts required before returning the draft')
    const issues = hardProblems(receipt.draft.html, {
      maxDiscountPercent: offers.maxDiscountPercent ?? 0,
      known: store.products.map((p) => p.title),
      brandName: store.brand.name,
      letter: false
    })
    if (receipt.artworkText) {
      const escaped = receipt.artworkText
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
      issues.push(
        ...hardProblems(receipt.draft.html + '<div>' + escaped + '</div>', {
          maxDiscountPercent: offers.maxDiscountPercent ?? 0,
          known: store.products.map((p) => p.title),
          brandName: store.brand.name,
          letter: false
        }).filter((i) => i.check === 'offer')
      )
    }
    if (issues.length)
      throw new Error(
        'Native email checks failed: ' +
          issues
            .slice(0, 3)
            .map((i) => i.problem)
            .join('; ')
      )
    const registered = await figmaRpc(db)('register_figma_workspace', {
      t: job.tenant_id,
      file: input.binding.fileKey,
      plan: input.binding.planKey,
      page_ids: input.binding.pages,
      archive: input.binding.archiveRevision
    })
    if (registered.error) throw new Error('Figma brand binding changed')
    const paths = []
    for (let i = 0; i < 2; i++) {
      const image = input.previews[i]!,
        bytes = Buffer.from(image.base64, 'base64')
      const png =
          bytes.length >= 24 &&
          bytes
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
        jpeg =
          bytes.length >= 4 &&
          bytes[0] === 255 &&
          bytes[1] === 216 &&
          bytes[2] === 255
      if (
        bytes.length > 1800000 ||
        !(image.mediaType === 'image/png' ? png : jpeg)
      )
        throw new Error('Invalid native preview')
      const path = `${job.tenant_id}/${job.id}/${i === 0 ? 'desktop' : 'phone'}.${png ? 'png' : 'jpg'}`
      const saved = await db.storage
        .from('figma-designs')
        .upload(path, bytes, { contentType: image.mediaType, upsert: true })
      if (saved.error) throw new Error('Native preview could not be stored')
      paths.push(path)
    }
    const output = {
      ...receipt,
      artifacts: { desktopPath: paths[0], phonePath: paths[1] }
    }
    const done = await figmaRpc(db)('finish_figma_design', {
      job: job.id,
      lease: input.lease,
      outcome: 'ready',
      output: output as Json
    })
    if (done.error) throw new Error('Figma result could not be committed')
  } else {
    const done = await figmaRpc(db)('finish_figma_design', {
      job: job.id,
      lease: input.lease,
      outcome: input.outcome,
      output: { error: input.error ?? 'Figma requires a status check' }
    })
    if (done.error) throw new Error('Figma status could not be recorded')
  }
  return { job, alreadyRecorded: false }
}
