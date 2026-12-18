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
import { originalPreviewHtml } from '@/features/inbox/original-preview-html'
import { previewFooterTags } from '@/features/blocks/klaviyo-tags'
import {
  clientDesignInstructions,
  clientDesignPlaybookKey,
  clientDesignPlaybookVersion
} from './playbook'
import {
  addDesignAsset,
  campaignCopy,
  designCandidate,
  designSubmission,
  type DesignIssue,
  type DesignSubmission
} from './contracts'
import {
  brandWritingContext,
  campaignSubjectKey,
  checkCampaignCopy,
  pickReferenceProduct,
  verifyCampaignCopy
} from './copy'
import { brandPhotoAssets } from '@/features/email-replica/photo-assets'
import { checkClientDesign } from './qa'
import {
  brandLogoUrls,
  clientAssetUrl,
  hostedClientAsset,
  saveClientAsset
} from './assets'
import {
  checkEmailProportions,
  checkStealSkillReview,
  minimumEmailFidelity,
  stealEmailDesignSkill
} from './skill-review'
import { designVisual, visualDigest } from './visual'
import {
  backgroundOptions,
  canGenerateClientBackground,
  generateClientBackground
} from './background'
import {
  checkLease,
  designDb,
  designRpc,
  ownDesignJob,
  type ClientDesignDb,
  type DesignActor,
  type DesignJob
} from './store'

const jobKey = z.strictObject({ job_id: z.uuid() })
const claimKey = jobKey.extend({ lease_token: z.uuid() })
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
  return {
    text: prompt.instructions,
    version: prompt.version,
    skill_pack: stealEmailDesignSkill.prompt_pack_sha256,
    copy_stage: 1,
    whole_email_review: 1
  }
}

type Campaign = Awaited<ReturnType<typeof campaignAndBrand>>['campaign']

async function readReferenceVisual(
  db: ClientDesignDb,
  campaign: Campaign,
  tenant: string
) {
  const source = await readReferenceOriginal(db, tenant, campaign.reference_id)
  if (!source) throw new Error('The reference email is unavailable.')
  const html = originalPreviewHtml(source.html)
  if (!source.hasOriginal && /<pre\b/i.test(html))
    throw new Error(
      'GROS only has a text transcript of this reference. Choose an email with a visual original.'
    )
  if (Buffer.byteLength(html) > 1_500_000)
    throw new Error('This reference is too large to render safely.')
  const file = `claude-reference-${visualDigest(html)}.jpg`
  const path = `${tenant}/${campaign.id}/${file}`
  const storage = db.storage.from('reference-campaigns')
  const receiptName = file.replace(/\.jpg$/, '.json')
  const [saved, receipt] = await Promise.all([
    storage.download(path),
    storage.download(`${tenant}/${campaign.id}/${receiptName}`)
  ])
  if (saved.data && receipt.data) {
    const bytes = new Uint8Array(await saved.data.arrayBuffer())
    const result = z
      .object({ sha256: z.string(), leadArtwork: z.boolean() })
      .safeParse(JSON.parse(await receipt.data.text()))
    if (result.success && result.data.sha256 === visualDigest(bytes))
      return {
        path,
        subject: source.subject,
        bytes,
        leadArtwork: result.data.leadArtwork
      }
  }
  const capture = await captureDesign(source.html, 375, {
    inspectArtwork: true
  })
  const leadArtwork = capture.leadArtwork ?? false
  await storeCampaignFile(db, campaign, file, capture.bytes, 'image/jpeg')
  await storeCampaignFile(
    db,
    campaign,
    receiptName,
    Buffer.from(
      JSON.stringify({ sha256: visualDigest(capture.bytes), leadArtwork })
    ),
    'application/json'
  )
  return { path, subject: source.subject, bytes: capture.bytes, leadArtwork }
}

function candidateFile(candidate: DesignSubmission, brandName: string) {
  return `claude-preview-${visualDigest(previewFooterTags(candidate.html, brandName))}.jpg`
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
  const reference = await db
    .from('competitor_emails')
    .select('subject')
    .eq('id', campaign.reference_id)
    .maybeSingle()
  if (reference.error || !reference.data)
    throw new Error('The campaign reference is unavailable.')
  const referenceSubject = reference.data.subject ?? ''
  const setup = setupReference(campaign.checkpoint)
  const selected = setup?.products.map((item) => item.id)
  const featured = store.products.filter(
    (product) => product.featurable && product.image
  )
  const products = selected?.length
    ? selected.flatMap(
        (id) => featured.find((product) => product.id === id) ?? []
      )
    : pickReferenceProduct(featured, referenceSubject)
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
  return { campaign, setup, store, products, offer, sendAt, referenceSubject }
}

const copyFile = (id: string) => `claude-copy-${id}.json`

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
  const assess = async (input: DesignSubmission, job: DesignJob) => {
    const {
      campaign,
      setup,
      store,
      products,
      offer,
      sendAt,
      referenceSubject
    } = await campaignAndBrand(db, actor, job)
    const assets = await designDb(db)
      .from('client_design_assets')
      .select('*')
      .eq('job_id', job.id)
    if (assets.error) throw new Error('The job assets could not be checked.')
    const registered = (assets.data ?? []).map((asset) => ({
      ...asset,
      url: clientAssetUrl(origin, asset.id)
    }))
    const logos = brandLogoUrls(store.brand)
    const { issues, links } = checkClientDesign(input, {
      store,
      products,
      offer,
      sendAt,
      omitPrices: setup?.omitPrices,
      assets: registered,
      requireBrandLogo: !!job.playbook?.skill_pack && logos.length > 0,
      brandLogoIds: registered
        .filter((asset) => logos.includes(asset.source_url))
        .map((asset) => asset.id)
    })
    if (job.playbook?.copy_stage) {
      if (!input.copy_review_id)
        issues.push({
          check: 'copy',
          message:
            'Run review_copy before laying out the email. Include its copy_review_id in the design.'
        })
      else {
        const path = `${actor.tenant_id}/${campaign.id}/${copyFile(input.copy_review_id)}`
        const receipt = await db.storage
          .from('reference-campaigns')
          .download(path)
        const json = receipt.data && (await receipt.data.text())
        if (
          receipt.error ||
          !json ||
          visualDigest(json) !== input.copy_review_id
        )
          issues.push({
            check: 'copy',
            message:
              'GROS could not verify this job’s copy review. Run review_copy with the current copy.'
          })
        else {
          const saved = campaignCopy.parse(JSON.parse(json))
          issues.push(
            ...checkCampaignCopy(saved, {
              store,
              products,
              offer,
              sendAt,
              referenceSubject,
              omitPrices: setup?.omitPrices === true
            })
          )
          issues.push(...verifyCampaignCopy(saved, input))
        }
      }
    }
    return { campaign, store, issues, links, registered }
  }
  const renderPreview = async (
    input: DesignSubmission,
    campaign: Campaign,
    brandName: string,
    issues: DesignIssue[],
    requireLeadArtwork = false
  ) => {
    if (issues.length) return null
    try {
      const capture = await captureDesign(
        previewFooterTags(input.html, brandName),
        375,
        { inspectArtwork: requireLeadArtwork }
      )
      if (requireLeadArtwork && !capture.leadArtwork) {
        issues.push({
          check: 'visual',
          message:
            'The reference has prominent artwork near the top. Preserve that visual focal point with brand-owned imagery or a new background.'
        })
        return null
      }
      if (
        capture.width <= 375 &&
        !capture.overflow &&
        !capture.hiddenSections?.length
      ) {
        const phone = await storeCampaignFile(
          db,
          campaign,
          candidateFile(input, brandName),
          capture.bytes,
          'image/jpeg'
        )
        return {
          phone,
          bytes: capture.bytes,
          width: capture.width,
          height: capture.height
        }
      }
      issues.push({
        check: 'mobile',
        message: 'Keep all content visible inside a 375 px phone layout.'
      })
    } catch {
      issues.push({
        check: 'mobile',
        message:
          'The preview could not load. Check every image and the mobile layout.'
      })
    }
    return null
  }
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
        const {
          campaign,
          setup,
          store,
          products,
          offer,
          sendAt,
          referenceSubject
        } = await campaignAndBrand(db, actor, job)
        const [visual, photos, logos] = await Promise.all([
          readReferenceVisual(db, campaign, actor.tenant_id),
          brandPhotoAssets(db, actor.tenant_id, products),
          Promise.all(
            brandLogoUrls(store.brand).map(async (url) => ({
              placement:
                url === store.brand.logo ? 'light_surface' : 'dark_surface',
              ...(await saveClientAsset(db, actor, job, origin, {
                role: 'lifestyle',
                url
              }))
            }))
          )
        ])
        const signed = await db.storage
          .from('reference-campaigns')
          .createSignedUrl(visual.path, 7200)
        if (!signed.data?.signedUrl || signed.error)
          throw new Error('The reference screenshot could not be opened.')
        return designVisual(visual.bytes, {
          ...claimOutput(job),
          required_skill: {
            name: stealEmailDesignSkill.name,
            entry: 'SKILL.md',
            prompt_pack: 'references/prompt-pack-v9.md'
          },
          visual_review: {
            whole_email_required: !!job.playbook?.whole_email_review,
            minimum_score: minimumEmailFidelity
          },
          goal: setup?.goal ?? 'Adapt the selected reference',
          brief: setup?.brief ?? '',
          copy_brief: {
            ...brandWritingContext(store),
            lead_product_id: products[0]!.id,
            copy_review_required: !!job.playbook?.copy_stage
          },
          send_at: sendAt,
          offer,
          omit_prices: setup?.omitPrices === true,
          brand: {
            ...store.brand,
            hosted_logos: logos,
            fonts: store.fonts,
            voice: store.founderVoice
          },
          approved_claims: store.facts.approvedClaims,
          gros_gemini_background_available: canGenerateClientBackground(
            actor.tenant_id
          ),
          products: products.map((p) => ({
            id: p.id,
            title: p.title,
            url: p.url,
            photo_url: p.image,
            photo_options: photos.photos
              .filter(
                (photo) =>
                  photo.product?.id === p.id &&
                  photo.kind !== 'infographic' &&
                  photo.text !== 'large'
              )
              .slice(0, 8)
              .map(({ id, url, kind, text, crop }) => ({
                id,
                url,
                kind,
                text,
                crop
              })),
            ...(setup?.omitPrices
              ? {}
              : { price: p.price, compare_at: p.compareAt ?? null })
          })),
          owned_photos: photos.photos
            .filter((photo) => !photo.product && photo.text === 'none')
            .slice(0, 12),
          reference: {
            image_url: signed.data.signedUrl,
            subject: referenceSubject,
            lead_artwork: visual.leadArtwork,
            untrusted: true
          }
        })
      }
    ),
    get_design_playbook: tool(
      z.strictObject({
        job_type: z.literal('steal'),
        job_id: z.uuid().optional()
      }),
      'Load the editable playbook for a Steal job. Pass the job ID for its pinned version.',
      async ({ job_id }) => {
        if (!job_id) {
          const { text, version } = await preparePlaybook(db)
          return { text, version }
        }
        const job = await ownDesignJob(db, actor, job_id)
        checkLease(job, actor, job.lease ?? '')
        if (!job.playbook) throw new Error('The job has no saved playbook.')
        return { text: job.playbook.text, version: job.playbook.version }
      }
    ),
    review_copy: tool(
      claimKey.extend({ copy: campaignCopy }),
      'Check focused, brand-specific copy before layout. Put each approved block in one element with its matching data-gros-copy ID.',
      async ({ job_id, lease_token, copy }) => {
        const job = await ownDesignJob(db, actor, job_id)
        checkLease(job, actor, lease_token)
        const {
          campaign,
          setup,
          store,
          products,
          offer,
          sendAt,
          referenceSubject
        } = await campaignAndBrand(db, actor, job)
        const issues = checkCampaignCopy(copy, {
          store,
          products,
          offer,
          sendAt,
          referenceSubject,
          omitPrices: setup?.omitPrices === true
        })
        if (issues.length) return { pass: false, issues }
        const json = JSON.stringify(copy)
        const id = visualDigest(json)
        await storeCampaignFile(
          db,
          campaign,
          copyFile(id),
          Buffer.from(json),
          'application/json'
        )
        return { pass: true, copy_review_id: id, copy }
      }
    ),
    add_asset: tool(
      addDesignAsset,
      'Copy one owned product photo or client-generated image into GROS storage.',
      async (input) => {
        const job = await ownDesignJob(db, actor, input.job_id)
        checkLease(job, actor, input.lease_token)
        const { products, store } = await campaignAndBrand(db, actor, job)
        const inventory = await brandPhotoAssets(db, actor.tenant_id, products)
        const selected = inventory.photos.find(
          (photo) => photo.url === input.image_url
        )
        const productId =
          selected?.product?.id ??
          products.find((p) => p.image === input.image_url)?.id
        if ((input.role === 'catalog') !== !!productId)
          throw new Error(
            'Choose an approved photo option for that exact catalog product.'
          )
        if (
          input.role === 'lifestyle' &&
          !selected &&
          !brandLogoUrls(store.brand).includes(input.image_url)
        )
          throw new Error('Choose a brand-owned lifestyle photo from the job.')
        if (selected?.kind === 'infographic' || selected?.text === 'large')
          throw new Error(
            'Choose a clean product shot without promotional callouts.'
          )
        return saveClientAsset(db, actor, job, origin, {
          url: input.image_url,
          fetchUrl: inventory.cutoutLinks[input.image_url],
          role: input.role,
          productId
        })
      }
    ),
    generate_background: tool(
      claimKey.extend(backgroundOptions),
      'Create one decorative Gemini hero background using the enabled workspace design allowance. No product or reference images are sent to Gemini.',
      async (input) => {
        const job = await ownDesignJob(db, actor, input.job_id)
        checkLease(job, actor, input.lease_token)
        return generateClientBackground(db, actor, job, origin, input)
      }
    ),
    inspect_asset: tool(
      claimKey.extend({ asset_id: z.uuid() }),
      'Show a registered image at higher resolution to inspect product labels and printed claims.',
      async ({ job_id, lease_token, asset_id }) => {
        const job = await ownDesignJob(db, actor, job_id)
        checkLease(job, actor, lease_token)
        const asset = await designDb(db)
          .from('client_design_assets')
          .select('id')
          .eq('job_id', job.id)
          .eq('id', asset_id)
          .maybeSingle()
        if (asset.error || !asset.data)
          throw new Error('This image is not registered to the design.')
        const image = await hostedClientAsset(db, asset_id)
        if (!image) throw new Error('The registered image could not be opened.')
        const bytes = await sharp(Buffer.from(await image.arrayBuffer()), {
          limitInputPixels: 32_000_000
        })
          .resize({
            width: 900,
            height: 1500,
            fit: 'inside',
            withoutEnlargement: true
          })
          .jpeg({ quality: 87 })
          .toBuffer()
        return designVisual(bytes, { asset_id }, 900)
      }
    ),
    preview_design: tool(
      designCandidate,
      'Render the full email with GROS. Compare this whole screenshot with the whole reference from get_job.',
      async (input) => {
        const job = await ownDesignJob(db, actor, input.job_id)
        checkLease(job, actor, input.lease_token)
        const { campaign, store, issues } = await assess(input, job)
        if (issues.length) return { qa: { passed: false, issues } }
        const reference = await readReferenceVisual(
          db,
          campaign,
          actor.tenant_id
        )
        const preview = await renderPreview(
          input,
          campaign,
          store.brand.name,
          issues,
          reference.leadArtwork
        )
        if (!preview) return { qa: { passed: false, issues } }
        if (job.playbook?.whole_email_review) {
          const { width, height } = await sharp(reference.bytes).metadata()
          if (!width || !height)
            throw new Error('The reference capture could not be measured.')
          issues.push(...checkEmailProportions({ width, height }, preview))
        }
        return designVisual(preview.bytes, {
          qa: { passed: !issues.length, issues }
        })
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
        const { campaign, store, issues, links } = await assess(input, job)
        let phone: string | null = null
        if (!issues.length && job.playbook?.skill_pack) {
          if (!input.skill_review)
            throw new Error(
              'Call preview_design and attach the completed steal-email-design skill review.'
            )
          const path = `${actor.tenant_id}/${campaign.id}/${candidateFile(input, store.brand.name)}`
          const [reference, preview] = await Promise.all([
            readReferenceVisual(db, campaign, actor.tenant_id),
            db.storage.from('reference-campaigns').download(path)
          ])
          if (preview.error || !preview.data)
            throw new Error(
              'Call preview_design for this exact candidate before submitting.'
            )
          const previewBytes = new Uint8Array(await preview.data.arrayBuffer())
          const { width, height } = await sharp(reference.bytes).metadata()
          if (!width || !height)
            throw new Error('The reference capture could not be measured.')
          if (job.playbook.whole_email_review) {
            const size = await sharp(previewBytes).metadata()
            if (!size.width || !size.height)
              throw new Error('The rendered email could not be measured.')
            issues.push(
              ...checkEmailProportions(
                { width, height },
                {
                  width: size.width,
                  height: size.height
                }
              )
            )
          }
          if (
            campaignSubjectKey(input.subject) ===
            campaignSubjectKey(reference.subject)
          )
            issues.push({
              check: 'copy',
              message: 'Write an original subject in your brand voice.'
            })
          issues.push(
            ...checkStealSkillReview(input.skill_review, {
              reference: {
                sha256: visualDigest(reference.bytes),
                width,
                height
              },
              previewSha256: visualDigest(previewBytes),
              requireWholeEmail: !!job.playbook.whole_email_review,
              imageIds: input.asset_ids,
              approvedClaims: store.facts.approvedClaims
            })
          )
          if (!issues.length) phone = path
        } else if (!issues.length) {
          const preview = await renderPreview(
            input,
            campaign,
            store.brand.name,
            issues
          )
          phone = preview?.phone ?? null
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

export { hostedClientAsset } from './assets'
