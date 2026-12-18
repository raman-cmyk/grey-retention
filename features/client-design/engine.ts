import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { z } from 'zod'
import type { Json } from '@/lib/supabase/database.types'
import {
  campaignTable,
  storeCampaignFile
} from '@/features/email-replica/campaign-store'
import { referenceCampaignSchema } from '@/features/email-replica/campaign-contract'
import { captureDesign } from '@/features/email-replica/capture'
import { setupReference } from '@/features/campaign-workspace/setup-reference'
import { readReferenceOriginal } from '@/features/campaign-workspace/reference-layout'
import { ownStoreSource } from '@/features/onboarding/store-source'
import { offersAt } from '@/features/email-build/ports'
import { SupabaseOfferSource } from '@/features/offers/source'
import { SupabaseMemoryStore } from '@/features/agents/supabase-stores'
import { resolvePrompt } from '@/features/prompts/resolve'
import { createImageFetcher } from '@/features/inbox/image-fetch'
import { sniffImage } from '@/features/inbox/images'
import { originalPreviewHtml } from '@/features/inbox/original-preview-html'
import { previewFooterTags } from '@/features/blocks/klaviyo-tags'
import {
  clientDesignInstructions,
  clientDesignPlaybookKey,
  clientDesignPlaybookVersion
} from './playbook'
import { addDesignAsset, designSubmission } from './contracts'
import { checkClientDesign } from './qa'
import {
  checkLease,
  designDb,
  designRpc,
  ownDesignJob,
  type ClientDesignDb,
  type DesignActor,
  type DesignAsset,
  type DesignJob
} from './store'

const bucket = 'client-design-assets'
const assetFetcher = createImageFetcher({
  accept: 'image/png,image/jpeg,image/webp,image/gif',
  protocols: ['https:'],
  ports: ['443']
})
const jobKey = z.strictObject({ job_id: z.uuid() })
const claimKey = jobKey.extend({ lease_token: z.uuid() })
const publiclyHosted = (origin: string, id: string) =>
  `${origin}/api/client-design/assets/${id}`
const claimOutput = (job: DesignJob) => ({
  id: job.id,
  type: job.type,
  status: job.status,
  send_at: job.send_at,
  build_by: job.build_by,
  lease_token: job.lease,
  lease_until: job.lease_until
})
const preparePlaybook = async (db: ClientDesignDb) => {
  const edit = new SupabaseMemoryStore(db)
  const prompt = await resolvePrompt(
    { key: clientDesignPlaybookKey, version: clientDesignPlaybookVersion },
    clientDesignInstructions,
    edit.promptEdit.bind(edit)
  )
  return { text: prompt.instructions, version: prompt.version }
}

async function campaignAndBrand(
  db: ClientDesignDb,
  actor: DesignActor,
  job: DesignJob
) {
  const [saved, store] = await Promise.all([
    campaignTable(db)
      .select('*')
      .eq('tenant_id', actor.tenant_id)
      .eq('id', job.campaign_id)
      .maybeSingle(),
    ownStoreSource(db).read(actor.tenant_id)
  ])
  const row = referenceCampaignSchema.safeParse(saved.data)
  if (saved.error || !row.success || store.sample)
    throw new Error('The live campaign or connected catalog is unavailable.')
  const campaign = row.data
  const setup = setupReference(campaign.checkpoint)
  const selected = setup?.products.map((item) => item.id)
  const featured = store.products.filter(
    (product) => product.featurable && product.image
  )
  const products = selected?.length
    ? selected.flatMap(
        (id) => featured.find((product) => product.id === id) ?? []
      )
    : featured.slice(0, 1)
  if (
    !products.length ||
    (selected?.length && products.length !== selected.length)
  )
    throw new Error('A selected product has no current catalog photo.')
  const sendAt = job.send_at ?? new Date().toISOString()
  const offers = await offersAt(
    new SupabaseOfferSource(db),
    actor.tenant_id,
    sendAt
  )
  const offer =
    offers.codes.find(
      (code) =>
        code.code === setup?.offer?.code &&
        code.percent === setup.offer.percent &&
        code.percent <= offers.maxDiscountPercent
    ) ?? null
  if (setup?.offer && !offer)
    throw new Error('The selected offer is no longer available.')
  return { campaign, setup, store, products, offer, sendAt }
}

export function clientDesignTools(
  db: ClientDesignDb,
  actor: DesignActor & { id: string },
  origin: string
) {
  const tool = <T extends z.ZodType>(
    input: T,
    description: string,
    run: (data: z.infer<T>) => Promise<unknown>
  ) => ({
    description,
    input,
    call: (args: unknown) => run(input.parse(args))
  })
  return {
    get_pending_jobs: tool(
      z.strictObject({
        brand_id: z.uuid().optional(),
        window_days: z.int().min(1).max(30).default(2)
      }),
      'List due email designs for the connected store.',
      async ({ brand_id, window_days }) => {
        if (brand_id && brand_id !== actor.tenant_id)
          throw new Error('This connector is scoped to a different store.')
        const now = new Date()
        const result = await designDb(db)
          .from('client_design_jobs')
          .select('id,type,status,send_at,build_by,lease_until,attempts')
          .eq('tenant_id', actor.tenant_id)
          .in('status', ['queued', 'claimed', 'qa_failed'])
          .lt('attempts', 3)
          .lte(
            'build_by',
            new Date(+now + window_days * 86400000).toISOString()
          )
          .order('build_by')
          .limit(50)
        if (result.error) throw new Error('Design jobs could not be loaded.')
        const seen = await designDb(db)
          .from('client_design_credentials')
          .update({ last_seen_at: now.toISOString() })
          .eq('id', actor.id)
        if (seen.error)
          throw new Error('The connector heartbeat could not be saved.')
        return {
          jobs: (result.data ?? [])
            .filter(
              (job) => !job.lease_until || Date.parse(job.lease_until) <= +now
            )
            .map((job) => ({
              id: job.id,
              type: job.type,
              send_at: job.send_at,
              build_by: job.build_by,
              status: 'queued'
            }))
        }
      }
    ),
    claim_job: tool(
      jobKey.extend({ claim_request: z.uuid().optional() }),
      'Claim a design for up to 60 minutes. Reuse the same claim_request on a network retry.',
      async ({ job_id, claim_request }) => {
        const playbook = await preparePlaybook(db)
        const claimed = (await designRpc(db, 'client_design_claim', {
          t: actor.tenant_id,
          actor: actor.actor_id,
          job: job_id,
          p_lease: claim_request ?? randomUUID(),
          p_playbook: playbook
        })) as unknown as DesignJob
        const latest = await designDb(db)
          .from('client_design_submissions')
          .select('version')
          .eq('job_id', job_id)
          .order('version', { ascending: false })
          .limit(1)
        if (latest.error)
          throw new Error('The saved design version is unavailable.')
        return {
          ...claimOutput(claimed),
          next_version: (latest.data?.[0]?.version ?? 0) + 1
        }
      }
    ),
    get_job: tool(
      jobKey,
      'Read the reference, current products, approved claims and brief for a claimed email.',
      async ({ job_id }) => {
        const job = await ownDesignJob(db, actor, job_id)
        checkLease(job, actor, job.lease ?? '')
        const { campaign, setup, store, products, offer, sendAt } =
          await campaignAndBrand(db, actor, job)
        const ref = await readReferenceOriginal(
          db,
          actor.tenant_id,
          campaign.reference_id
        )
        if (!ref) throw new Error('The reference is no longer available.')
        const layoutHtml = originalPreviewHtml(ref.html)
        if (Buffer.byteLength(layoutHtml) > 1_500_000)
          throw new Error(
            'This reference is too large to return through the connector.'
          )
        const imagePath = `${actor.tenant_id}/${campaign.id}/claude-reference.jpg`
        const { data: existing } = await db.storage
          .from('reference-campaigns')
          .exists(imagePath)
        if (!existing) {
          const screenshot = await captureDesign(ref.html, 375)
          await storeCampaignFile(
            db,
            campaign,
            'claude-reference.jpg',
            screenshot.bytes,
            'image/jpeg'
          )
        }
        const signed = await db.storage
          .from('reference-campaigns')
          .createSignedUrl(imagePath, 7200)
        if (!signed.data?.signedUrl || signed.error)
          throw new Error('The reference screenshot could not be opened.')
        return {
          ...claimOutput(job),
          goal: setup?.goal ?? 'Adapt the selected reference',
          brief: setup?.brief ?? '',
          send_at: sendAt,
          offer,
          omit_prices: setup?.omitPrices === true,
          brand: {
            ...store.brand,
            fonts: store.fonts,
            voice: store.founderVoice
          },
          approved_claims: store.facts.approvedClaims,
          products: products.map((p) => ({
            id: p.id,
            title: p.title,
            url: p.url,
            photo_url: p.image,
            ...(setup?.omitPrices
              ? {}
              : { price: p.price, compare_at: p.compareAt ?? null })
          })),
          reference: {
            image_url: signed.data.signedUrl,
            html: layoutHtml,
            untrusted: true
          }
        }
      }
    ),
    get_design_playbook: tool(
      z.strictObject({
        job_type: z.literal('steal'),
        job_id: z.uuid().optional()
      }),
      'Load the editable playbook for a Steal job. Pass the job ID for its pinned version.',
      async ({ job_id }) => {
        if (!job_id) return preparePlaybook(db)
        const job = await ownDesignJob(db, actor, job_id)
        checkLease(job, actor, job.lease ?? '')
        if (!job.playbook) throw new Error('The job has no saved playbook.')
        return job.playbook
      }
    ),
    add_asset: tool(
      addDesignAsset,
      'Copy one owned product photo or client-generated image into GROS storage.',
      async (input) => {
        const job = await ownDesignJob(db, actor, input.job_id)
        checkLease(job, actor, input.lease_token)
        const { products } = await campaignAndBrand(db, actor, job)
        const product = products.find((item) => item.image === input.image_url)
        if ((input.role === 'catalog') !== !!product)
          throw new Error(
            'For a catalog asset, use the exact selected product photo URL.'
          )
        const seen = await designDb(db)
          .from('client_design_assets')
          .select('*')
          .eq('job_id', job.id)
          .eq('source_url', input.image_url)
          .eq('role', input.role)
          .maybeSingle()
        if (seen.error) throw new Error('The saved asset could not be checked.')
        if (seen.data)
          return {
            asset_id: seen.data.id,
            url: publiclyHosted(origin, seen.data.id)
          }
        if (new URL(input.image_url).origin === origin)
          throw new Error(
            'Paste the original image URL when registering an asset.'
          )
        const image = await assetFetcher.fetch(input.image_url, {
          maxBytes: 3000000,
          timeoutMs: 12000
        })
        if (!image.ok || !sniffImage(image.bytes))
          throw new Error(
            'Use a direct HTTPS URL to a supported image under 3 MB.'
          )
        const format = sniffImage(image.bytes)!
        const type = format.contentType
        if (
          !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(type)
        )
          throw new Error('Use a JPEG, PNG, WebP or GIF.')
        const decoded = await sharp(image.bytes, {
          limitInputPixels: 32_000_000
        }).metadata()
        if (
          !decoded.width ||
          !decoded.height ||
          decoded.width * decoded.height > 32_000_000
        )
          throw new Error('The image is too large to render safely.')
        const assetId = randomUUID()
        const path = `${actor.tenant_id}/${job.id}/${assetId}`
        const storage = db.storage.from(bucket)
        const saved = await storage.upload(path, image.bytes, {
          contentType: type,
          upsert: false
        })
        if (saved.error) throw new Error('The image could not be stored.')
        try {
          const asset = (await designRpc(db, 'client_design_add_asset', {
            t: actor.tenant_id,
            actor: actor.actor_id,
            job: job.id,
            p_lease: input.lease_token,
            p_asset: assetId,
            p_source: input.image_url,
            p_path: path,
            p_role: input.role,
            p_product: product?.id ?? null
          })) as unknown as DesignAsset
          if (asset.id !== assetId) await storage.remove([path])
          return { asset_id: asset.id, url: publiclyHosted(origin, asset.id) }
        } catch (error) {
          const state = await designDb(db)
            .from('client_design_assets')
            .select('id')
            .eq('job_id', job.id)
            .eq('source_url', input.image_url)
            .eq('role', input.role)
            .maybeSingle()
          if (state.data && state.data.id !== assetId)
            await storage.remove([path])
          if (state.data)
            return {
              asset_id: state.data.id,
              url: publiclyHosted(origin, state.data.id)
            }
          throw error
        }
      }
    ),
    submit_design: tool(
      designSubmission,
      'Submit HTML and sections. Returns deterministic QA feedback for this design version.',
      async (input) => {
        const job = await ownDesignJob(db, actor, input.job_id)
        const { lease_token: lease, ...design } = input
        const digest = createHash('sha256')
          .update(JSON.stringify(design))
          .digest('hex')
        const seen = await designDb(db)
          .from('client_design_submissions')
          .select('id,digest,qa')
          .eq('job_id', job.id)
          .eq('version', input.version)
          .maybeSingle()
        if (seen.error)
          throw new Error('The submitted design could not be checked.')
        if (seen.data) {
          if (seen.data.digest !== digest)
            throw new Error('That version already has different content.')
          return {
            design_id: seen.data.id,
            qa: seen.data.qa,
            status: job.status
          }
        }
        checkLease(job, actor, input.lease_token)
        const { campaign, setup, store, products, offer, sendAt } =
          await campaignAndBrand(db, actor, job)
        const assets = await designDb(db)
          .from('client_design_assets')
          .select('*')
          .eq('job_id', job.id)
        if (assets.error)
          throw new Error('The job assets could not be checked.')
        const { issues, links } = checkClientDesign(input, {
          store,
          products,
          offer,
          sendAt,
          omitPrices: setup?.omitPrices,
          assets: (assets.data ?? []).map((asset) => ({
            ...asset,
            url: publiclyHosted(origin, asset.id)
          }))
        })
        let phone: string | null = null
        if (!issues.length) {
          try {
            const capture = await captureDesign(
              previewFooterTags(input.html, store.brand.name),
              375
            )
            if (
              capture.width > 375 ||
              capture.overflow ||
              capture.hiddenSections?.length
            )
              issues.push({
                check: 'mobile',
                message:
                  'Keep all content visible inside a 375 px phone layout.'
              })
            else
              phone = await storeCampaignFile(
                db,
                campaign,
                `claude-preview-${digest}.jpg`,
                capture.bytes,
                'image/jpeg'
              )
          } catch {
            issues.push({
              check: 'mobile',
              message:
                'The preview could not load. Check every image and the mobile layout.'
            })
          }
        }
        return designRpc(db, 'client_design_submit', {
          t: actor.tenant_id,
          actor: actor.actor_id,
          job: job.id,
          p_lease: lease,
          p_version: input.version,
          p_digest: digest,
          p_design: design as Json,
          p_qa: { passed: !issues.length, issues },
          p_draft: !issues.length
            ? {
                subject: input.subject,
                preview: input.preview_text,
                html: input.html,
                links
              }
            : null,
          p_phone: phone
        })
      }
    ),
    push_to_klaviyo: tool(
      jobKey,
      'Return the approval state for a QA-passed draft. The owner can approve from GROS.',
      async ({ job_id }) => {
        const job = await ownDesignJob(db, actor, job_id)
        if (!['awaiting_approval', 'scheduled', 'sent'].includes(job.status))
          throw new Error('Submit a design that passes QA first.')
        return {
          status: job.status,
          review_url: `${origin}/campaign-design/${job.campaign_id}`
        }
      }
    ),
    report_problem: tool(
      claimKey.extend({ reason: z.string().trim().min(1).max(760) }),
      'Save an actionable problem on the claimed job.',
      async ({ job_id, lease_token, reason }) => {
        await designRpc(db, 'client_design_problem', {
          t: actor.tenant_id,
          actor: actor.actor_id,
          job: job_id,
          p_lease: lease_token,
          reason
        })
        return { status: 'needs_you' }
      }
    )
  }
}

export async function hostedClientAsset(db: ClientDesignDb, id: string) {
  const assetId = z.uuid().safeParse(id)
  if (!assetId.success) return null
  const result = await designDb(db)
    .from('client_design_assets')
    .select('path')
    .eq('id', assetId.data)
    .maybeSingle()
  if (result.error || !result.data) return null
  const image = await db.storage.from(bucket).download(result.data.path)
  if (
    image.error ||
    !image.data ||
    !/^image\/(?:jpeg|png|webp|gif)$/.test(image.data.type)
  )
    return null
  return image.data
}
