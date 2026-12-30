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
import {
  captureDesign,
  fetchCaptureImage
} from '@/features/email-replica/capture'
import {
  ownMessageOf,
  setupReference
} from '@/features/campaign-workspace/setup-reference'
import { referenceBrief } from '@/features/campaign-workspace/setup-defaults'
import { typedBrief } from '@/features/campaign-workspace/setup-contract'
import { setupTable } from '@/features/campaign-workspace/setup-store'
import { readReferenceOriginal } from '@/features/campaign-workspace/reference-layout'
import { catalogBucket } from '@/features/admin-email-catalog/contracts'
import { readCatalogReferenceEntry } from '@/features/admin-email-catalog/references'
import { ownStoreSource } from '@/features/onboarding/store-source'
import { offersAt, type Store } from '@/features/email-build/ports'
import { SupabaseOfferSource } from '@/features/offers/source'
import { SupabaseMemoryStore } from '@/features/agents/supabase-stores'
import { resolvePrompt } from '@/features/prompts/resolve'
import { originalPreviewHtml } from '@/features/inbox/original-preview-html'
import { angleForEmail } from '@/features/angles/use'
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
  locateDesignIssue,
  type DesignIssue,
  type DesignSubmission
} from './contracts'
import {
  brandWritingContext,
  campaignOffer,
  campaignSubjectKey,
  checkCampaignCopy,
  originalCampaignBrief,
  pickReferenceProduct,
  verifyCampaignCopy
} from './copy'
import { copyFile, readCopyReceipt } from './copy-receipts'
import {
  brandDesignIcons,
  designClaimEvidence,
  readBrandSocials,
  readDesignFacts
} from './brand-kit'
import { socialIconPath } from './social-platforms'
import {
  assetProductSource,
  hasVerifiedProductPhoto,
  readClientProductPhotos
} from './product-photos'
import {
  productPhotoOptions,
  recoverProductSource
} from './product-source-previews'
import { readFooterBrand } from '@/features/brand-footer/data'
import { footerLogo, withoutFooter } from '@/features/brand-footer/render'
import { ownFooterIssues, withGrosFooter } from './brand-footer'
import { checkClientDesign } from './qa'
import {
  brandPhotoPage,
  cutoutBrowseId,
  isScenePhoto,
  openBrandPhoto,
  photoSource,
  photoSources,
  readBrandPhotos
} from './brand-photos'
import {
  acceptedPictures,
  asksForPicture,
  findRepeats,
  isScene,
  lastUse,
  pictureKey,
  readRecentEmails,
  recentScenesBrief,
  repeatIssues,
  stillAsks
} from './recent-pictures'
import { readCampaignContext } from './campaign-context'
import {
  campaignDirectionIssues,
  chooseCampaignDirection,
  currentDirectionOffer,
  leadProduct,
  ownersAngle
} from './campaign-direction'
import { readReferenceDirection } from './reference-direction'
import { editorialPlanSchema } from './editorial-contract'
import {
  checkEditorialCta,
  readEditorialContext,
  verifyEditorialPlan
} from './editorial-context'
import {
  artworkTypes,
  finishArtworkUpload,
  reserveArtworkUpload
} from './uploads'
import {
  brandLogoUrls,
  clientAssetUrl,
  hostedClientAsset,
  ownLogoRead,
  saveClientAsset
} from './assets'
import {
  checkEmailProportions,
  checkFlowReview,
  checkStealSkillReview,
  minimumEmailFidelity,
  stealEmailDesignSkill,
  checkFlowRichness
} from './skill-review'
import {
  DesignToolVisual,
  designDetailVisual,
  designDiagnosticVisual,
  designVisual,
  visualDigest
} from './visual'
import {
  backgroundOptions,
  canGenerateClientBackground,
  generateClientBackground
} from './background'
import {
  canGenerateClientProductArtwork,
  generateClientProductArtwork,
  productArtworkOptions
} from './product-artwork'
import {
  productArtworkLookup,
  reuseProductArtwork
} from './reusable-product-artwork'
import {
  flowImageToolPolicy,
  grosImageGeneration,
  grosImageToolPolicy
} from './image-tool-policy'
import { flowOffer } from '@/features/journey/flow-offer'
import { storeFamilies, withFlowFonts, withoutFlowFonts } from './flow-fonts'
import { weightProblem } from '@/features/email-build/hard-checks'
import { fontBrief, settleFonts } from './email-fonts'
import { sharpen } from './sharp'
import { checkFlowBrand, flowBrandLook } from './flow-brand'
import { readFlowChanges } from '@/features/journey/changes'
import {
  flowPackFor,
  keptFonts,
  madeFlowEmails,
  readFlowPack
} from '@/features/journey/flow-pack'
import { brandFonts } from '@/features/onboarding/brand-fonts'
import { isNonProduct } from '@/features/onboarding/catalog/non-product'
import {
  flowStepOf,
  isTextStep,
  recipeStep,
  type FlowStep
} from '@/features/journey/recipes'
import { minutesOf } from '@/features/journey/times'
import {
  checkFlowText,
  flowTextBrief,
  flowTextInstructions,
  flowTextPromptKey,
  flowTextPromptVersion,
  tidyText
} from '@/features/journey/text-step'
import {
  brandProducts,
  leavesPricesOut,
  changedByOwner,
  checkFlowStep,
  flowStepBrief,
  flowStepDirection,
  productsToShow,
  flowStepInstructions,
  flowStepPromptKey,
  flowStepPromptVersion,
  keepsLeadArtwork
} from '@/features/journey/step'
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
    editorial_stage: 1,
    product_placements: 1,
    creative_adaptation: 1,
    whole_email_review: 1,
    reference_scale: 2
  }
}

/**
 * FLOW-DESIGN-001: an email of a flow has its own whole playbook: the words
 * for this moment first, then the owner's design pack. It clones nothing.
 */
const prepareFlowPlaybook = async (db: ClientDesignDb) => {
  const edit = new SupabaseMemoryStore(db)
  const prompt = await resolvePrompt(
    { key: flowStepPromptKey, version: flowStepPromptVersion },
    flowStepInstructions,
    edit.promptEdit.bind(edit)
  )
  return {
    text: prompt.instructions,
    version: `flow.${prompt.version}`,
    flow_step: 1 as const,
    flow_design: 1 as const,
    copy_stage: 1,
    editorial_stage: 1 as const,
    product_placements: 1 as const,
    reference_scale: 2 as const
  }
}

/** FLOW-115: a text of a flow has its own short playbook and no design one. */
const prepareTextPlaybook = async (db: ClientDesignDb) => {
  const edit = new SupabaseMemoryStore(db)
  const prompt = await resolvePrompt(
    { key: flowTextPromptKey, version: flowTextPromptVersion },
    flowTextInstructions,
    edit.promptEdit.bind(edit)
  )
  return {
    text: prompt.instructions,
    version: `text.${prompt.version}`,
    flow_step: 1 as const
  }
}

/** The step of a job that is a text of a flow; null for any other job. */
async function textStepOf(
  db: ClientDesignDb,
  actor: DesignActor,
  job: DesignJob
) {
  if (job.type !== 'sequence_step') return null
  const saved = await campaignTable(db)
    .select('checkpoint')
    .eq('tenant_id', actor.tenant_id)
    .eq('id', job.campaign_id)
    .maybeSingle()
  if (saved.error || !saved.data)
    throw new Error('The flow of this job could not be read.')
  const step = flowStepOf(saved.data.checkpoint)
  return step && isTextStep(step) ? step : null
}

/** The tools a text job works with. Every other one is about a design. */
const textTools = new Set([
  'get_pending_jobs',
  'claim_job',
  'renew_lease',
  'get_job',
  'get_design_playbook',
  'get_saved_design',
  'submit_text',
  'push_to_klaviyo',
  'report_problem'
])

const uncheckedDraft = {
  check: 'review',
  message:
    'GROS could not finish checking this draft. Check its products, prices and links before using it.'
}

type Campaign = Awaited<ReturnType<typeof campaignAndBrand>>['campaign']

/** FLOW-107: what the owner asked to change in this flow email. */
/** The brand's own font files. None is no reason to stop a design. */
const readFlowFonts = async (db: ClientDesignDb, tenant: string) =>
  (await brandFonts(db, tenant).catch(() => [])).flatMap(({ faces }) => faces)

/** Every colour GROS found on the store's site, beside the four it uses. */
const readKitColours = async (db: ClientDesignDb, tenant: string) => {
  const kit = await db
    .from('brand_kits')
    .select('colors')
    .eq('tenant_id', tenant)
    .maybeSingle()
  return (kit.data?.colors ?? []).slice(0, 16)
}

/** Logos and the founder's portrait may be in every email. */
const alwaysAllowed = (store: Store) => [
  ...brandLogoUrls(store.brand),
  ...[store.confirmed?.founder?.photo?.image ?? []].flat()
]

async function flowEmailChanges(
  db: ClientDesignDb,
  actor: DesignActor,
  campaign: { id: string; checkpoint: unknown }
) {
  if (!flowStepOf(campaign.checkpoint)) return []
  const changes = await readFlowChanges(db, actor.tenant_id, {
    job: campaign.id
  })
  // Never a design that misses the owner's request without a word.
  if (!changes)
    throw new Error('The changes the owner asked for could not be read.')
  return changes
}

async function readReferenceVisual(
  db: ClientDesignDb,
  campaign: Campaign,
  tenant: string,
  scale: 1 | 2 = 1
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
  if (source.catalogImagePath) {
    const { data, error } = await db.storage
      .from(catalogBucket)
      .download(source.catalogImagePath)
    if (error || !data)
      throw new Error('The library preview could not be opened.')
    const bytes = new Uint8Array(await data.arrayBuffer())
    const path = await storeCampaignFile(
      db,
      campaign,
      `claude-reference-${visualDigest(bytes)}.jpg`,
      bytes,
      'image/jpeg'
    )
    return {
      path,
      subject: source.subject,
      html,
      bytes,
      leadArtwork: source.catalogLeadArtwork ?? false
    }
  }
  const file = `claude-reference-${scale === 1 ? '' : `${scale}x-`}${visualDigest(html)}.jpg`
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
        html,
        bytes,
        leadArtwork: result.data.leadArtwork
      }
  }
  const capture = await captureDesign(source.html, 375, {
    inspectArtwork: true,
    scale
  })
  const leadArtwork = capture.leadArtwork ?? false
  const bytes =
    scale === 1
      ? capture.bytes
      : await sharp(capture.bytes)
          .resize({
            width: 750,
            height: 20000,
            fit: 'inside',
            withoutEnlargement: true
          })
          .jpeg({ quality: 90 })
          .toBuffer()
  await storeCampaignFile(db, campaign, file, bytes, 'image/jpeg')
  await storeCampaignFile(
    db,
    campaign,
    receiptName,
    Buffer.from(JSON.stringify({ sha256: visualDigest(bytes), leadArtwork })),
    'application/json'
  )
  return { path, subject: source.subject, html, bytes, leadArtwork }
}

function candidateFile(candidate: DesignSubmission, brandName: string) {
  return `claude-preview-${visualDigest(previewFooterTags(candidate.html, brandName))}.jpg`
}

async function campaignInputs(
  db: ClientDesignDb,
  actor: DesignActor,
  job: DesignJob
) {
  const saved = await campaignTable(db)
    .select('*')
    .eq('tenant_id', actor.tenant_id)
    .eq('id', job.campaign_id)
    .maybeSingle()
  const row = referenceCampaignSchema.safeParse(saved.data)
  // A product the owner already chose for this campaign stays in it.
  const store = await ownStoreSource(db).read(actor.tenant_id, {
    keep: row.success
      ? ((ownMessageOf(setupReference(row.data.checkpoint)) === undefined
          ? setupReference(row.data.checkpoint)?.products.map((p) => p.id)
          : [job.playbook?.campaign_direction?.lead_product_id ?? []].flat()) ??
        job.playbook?.campaign_direction?.product_ids)
      : undefined
  })
  if (saved.error || !row.success || store.sample)
    throw new Error('The live campaign or connected catalog is unavailable.')
  // FLOW-DESIGN-001: the picture a flow email starts from is its pack's.
  const pack = job.playbook?.flow_pack
  const campaign =
    pack && 'id' in pack ? { ...row.data, reference_id: pack.email } : row.data
  const reference = await db
    .from('competitor_emails')
    .select('subject')
    .eq('id', campaign.reference_id)
    .maybeSingle()
  if (reference.error) throw new Error('The campaign reference is unavailable.')
  const catalog = reference.data
    ? null
    : await readCatalogReferenceEntry(
        db,
        actor.tenant_id,
        campaign.reference_id
      )
  if (!reference.data && !catalog)
    throw new Error('The campaign reference is unavailable.')
  const referenceSubject =
    reference.data?.subject ??
    (catalog?.labels?.headline || catalog?.title || '')
  const setup = setupReference(campaign.checkpoint)
  const selected = setup?.products.map((item) => item.id)
  const featured = store.products.filter(
    (product) => product.featurable && product.image
  )
  const availableSelection =
    selected?.flatMap(
      (id) => featured.find((product) => product.id === id) ?? []
    ) ?? []
  const chosen = availableSelection.length
    ? availableSelection
    : pickReferenceProduct(featured, referenceSubject)
  // FLOW-102: a flow email shows one stand-in product, the same one for the
  // whole job, because the reader's own product is filled in when it sends.
  const step = flowStepOf(campaign.checkpoint)
  const pinned = featured.find(
    (product) =>
      product.id === job.playbook?.campaign_direction?.lead_product_id
  )
  const lead = [pinned ?? chosen[0]].flatMap((p) => p ?? [])
  // FLOW-109: an email about the brand may show a few products as they are.
  // They stay the same for the job, so a change by chat meets the same ones.
  const shown = step ? brandProducts(step) : null
  // GROS-ASK-005: his own words, when the email is about no product. Its
  // stand-in only fills a field: the same one all along, with or without photo.
  const ownerMessage = step ? undefined : ownMessageOf(setup)
  const standIn =
    store.products.find(
      ({ id }) => id === job.playbook?.campaign_direction?.lead_product_id
    ) ??
    chosen[0] ??
    store.products[0]
  const products = !step
    ? ownerMessage === undefined
      ? chosen
      : [standIn].flatMap((p) => p ?? [])
    : shown === null
      ? lead
      : [
          ...new Set([
            ...lead,
            ...(job.playbook?.campaign_direction?.product_ids ?? []).flatMap(
              (id) => featured.find((p) => p.id === id) ?? []
            ),
            ...featured.filter((p) => !isNonProduct(p))
          ])
        ].slice(0, shown)
  if (!products.length)
    throw new Error('No current catalog product is available for the draft.')

  const sendAt = job.send_at ?? new Date().toISOString()
  const planningAt = new Date(
    Math.max(Date.parse(sendAt), Date.now())
  ).toISOString()
  const offers = await offersAt(
    new SupabaseOfferSource(db),
    actor.tenant_id,
    planningAt
  )
  const eligibleOffers = offers.codes.filter(
    ({ percent }) => percent <= offers.maxDiscountPercent
  )
  const offer =
    eligibleOffers.find(
      (code) =>
        code.code === setup?.offer?.code && code.percent === setup.offer.percent
    ) ?? null
  return {
    campaign,
    setup,
    step,
    store,
    products,
    offer,
    eligibleOffers,
    ownerMessage,
    maxDiscountPercent: offers.maxDiscountPercent,
    sendAt,
    planningAt,
    referenceSubject,
    // A flow email keeps sending, and only what a reader left in the cart or
    // looked at has a price GROS can keep right.
    omitPrices:
      setup?.omitPrices === true || (step !== null && leavesPricesOut(step))
  }
}

async function campaignAndBrand(
  db: ClientDesignDb,
  actor: DesignActor,
  job: DesignJob
) {
  const input = await campaignInputs(db, actor, job)
  const { store, products, eligibleOffers } = input
  const [facts, productPhotos, socials] = await Promise.all([
    readDesignFacts(db, actor.tenant_id),
    // An email about no product looks for no photo of its stand-in.
    readClientProductPhotos(
      db,
      actor.tenant_id,
      input.ownerMessage === undefined ? products : []
    ),
    readBrandSocials(db, actor.tenant_id)
  ])
  const claims = designClaimEvidence(
    store.facts.approvedClaims,
    facts,
    products,
    productPhotos
  )
  const groundedStore = {
    ...store,
    facts: { ...store.facts, approvedClaims: claims }
  }
  const savedDirection = job.playbook?.campaign_direction
  const offer = savedDirection
    ? currentDirectionOffer(savedDirection, eligibleOffers)
    : input.offer
  const direction =
    savedDirection &&
    ((savedDirection.offer.kind === 'percent' && !offer) ||
      (savedDirection.offer.kind === 'shipping' &&
        JSON.stringify(savedDirection.offer.policy) !==
          JSON.stringify(store.facts.freeShipping)))
      ? {
          ...savedDirection,
          offer: {
            kind: 'needs_review' as const,
            reason:
              'The approved offer changed or expired. Save the draft for review and choose an eligible offer in GROS.'
          }
        }
      : savedDirection
  return {
    ...input,
    store: groundedStore,
    offer,
    eligibleOffers: direction ? (offer ? [offer] : []) : eligibleOffers,
    direction,
    facts,
    productPhotos,
    socials
  }
}

async function prepareCampaignDirection(
  db: ClientDesignDb,
  actor: DesignActor,
  job: DesignJob
) {
  const input = await campaignInputs(db, actor, job)
  const {
    setup,
    campaign,
    store,
    products,
    offer,
    eligibleOffers,
    ownerMessage
  } = input
  if (input.step) {
    // A failed read is not the same as a store without a code.
    if (
      recipeStep(input.step)?.offer &&
      !(await new SupabaseOfferSource(db).offers(
        actor.tenant_id,
        input.planningAt
      ))
    )
      throw new Error(
        'GROS could not read the store’s discount codes. Claim the job again.'
      )
    return flowStepDirection(
      input.step,
      products,
      flowOffer(
        input.step,
        eligibleOffers,
        job.playbook?.campaign_direction?.offer
      )
    )
  }
  const [reference, saved] = await Promise.all([
    readReferenceOriginal(db, actor.tenant_id, campaign.reference_id),
    setup
      ? setupTable(db)
          .select('input')
          .eq('tenant_id', actor.tenant_id)
          .eq('actor_id', campaign.actor_id)
          .eq('id', setup.id)
          .maybeSingle()
      : null
  ])
  if (!reference) throw new Error('The campaign reference is unavailable.')
  if (saved?.error)
    throw new Error(
      'The saved campaign setup could not be read. Retry the claim.'
    )
  const isDefault = (value: string | undefined) => {
    const brief = originalCampaignBrief(value)
    return (
      brief === referenceBrief ||
      brief.startsWith(
        'Use the reference for layout and visual rhythm. Build an original campaign for our selected products.'
      )
    )
  }
  const planned = saved?.data
    ? saved.data.input.mode !== 'steal'
    : !!campaign.checkpoint.setup
  const ownerGoal = setup?.goal
  const ownerBrief = setup?.brief
  const evidence = planned
    ? null
    : await readCampaignContext(db, actor.tenant_id, input).catch(() => null)
  const ranked =
    evidence?.offers.history_status === 'complete'
      ? evidence.offers.historical_evidence.flatMap(
          ({ code, percent, measured_result }) =>
            code && percent && measured_result && measured_result.campaigns >= 3
              ? [{ code, percent, rpr: measured_result.rpr }]
              : []
        )
      : []
  const goal = ownerGoal && !isDefault(ownerGoal) ? ownerGoal : null
  const brief = ownerBrief && !isDefault(ownerBrief) ? ownerBrief : null
  const typedIn = saved?.data?.input ?? null
  const mode = typedIn?.mode
  const lead = leadProduct({
    planned,
    products,
    rankedProducts: evidence?.winning_products
  })
  // ANGLE-002: null when the brand approved none; then all is as before.
  // An email about no product has no reason to buy one (GROS-ASK-005).
  const approved =
    ownerMessage !== undefined
      ? null
      : await angleForEmail(db, {
          tenantId: actor.tenant_id,
          key: `design:${job.id}`,
          sendAt: campaign.send_at ?? job.send_at,
          plannedAt: campaign.created_at,
          audience: setup?.audience.label ?? null,
          product: lead.title,
          catalog: store.products.map(({ title }) => title),
          // The goals of a sequence come from the library, not from the owner.
          ownerWords: ownersAngle(
            mode === 'sequence' ? null : goal && typedBrief(typedIn, goal),
            brief && typedBrief(typedIn, brief)
          )
        })
  return chooseCampaignDirection({
    ref: readReferenceDirection(reference),
    planned,
    ownerGoal: goal,
    ownerBrief: brief,
    approved,
    audience: setup?.audience.label ?? null,
    noOffer: saved?.data?.input.referenceOffer === 'none',
    selectedOffer: !!setup?.offer,
    ownerMessage,
    selected: offer,
    eligible: eligibleOffers,
    shipping: store.facts.freeShipping,
    products,
    rankedProducts: evidence?.winning_products,
    brandAngles: evidence?.angles.brand_book,
    measuredAngles: evidence?.angles.measured_angles,
    measuredOffers: ranked
  })
}

/** FLOW-DESIGN-001: the playbook, look and direction of a flow email. */
async function prepareFlowEmail(
  db: ClientDesignDb,
  actor: DesignActor,
  job: DesignJob
) {
  const row = await campaignTable(db)
    .select('id,reference_id,checkpoint')
    .eq('tenant_id', actor.tenant_id)
    .eq('id', job.campaign_id)
    .maybeSingle()
  const step = flowStepOf(row.data?.checkpoint)
  if (row.error || !row.data || !step)
    throw new Error('The flow of this job could not be read.')
  const [playbook, flow_pack] = await Promise.all([
    prepareFlowPlaybook(db),
    flowPackFor(db, actor.tenant_id, row.data, step)
  ])
  const prepared = { ...playbook, flow_pack }
  // The lead product of an earlier claim stays, the look can be another.
  const direction = await prepareCampaignDirection(db, actor, {
    ...job,
    playbook: {
      ...prepared,
      campaign_direction: job.playbook?.campaign_direction
    }
  })
  return [prepared, direction] as const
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
    call: async (args: unknown) => {
      const data = input.parse(args)
      const result = await run(data)
      const jobId = jobKey.pick({ job_id: true }).loose().safeParse(data)
      const lease_until = jobId.success
        ? (await ownDesignJob(db, actor, jobId.data.job_id)).lease_until
        : null
      if (result instanceof DesignToolVisual)
        return new DesignToolVisual(
          { ...result.brief, lease_until },
          result.images
        )
      return { ...(result as Record<string, unknown>), lease_until }
    }
  })
  // A slow or huge logo is left out, not waited for.
  const footerLogoLimits = { maxBytes: 3_000_000, timeoutMs: 10_000 }
  /** The owner's footer. A logo that cannot be loaded gives way to the store
   * name, and a footer that cannot be read to the simple one: a footer never
   * stops a design. */
  const addFooter = async (html: string) => {
    const view = await readFooterBrand(db, actor.tenant_id).catch(() => null)
    if (!view?.style) return withGrosFooter(html)
    const logo = footerLogo(view.style, view.brand)
    const loads =
      !logo ||
      (await fetchCaptureImage(logo, footerLogoLimits)
        .then((image) => image.ok)
        .catch(() => false))
    return withGrosFooter(html, {
      brand: loads
        ? view.brand
        : { ...view.brand, logo: undefined, logoOnDark: undefined },
      footer: { style: view.style, socials: view.socials }
    })
  }
  /** What GROS adds to every design: each font in its place, the files of
   * those fonts, and the footer. */
  const finish = async <T extends Pick<DesignSubmission, 'html' | 'sections'>>(
    design: T,
    job: DesignJob
  ): Promise<{
    input: T
    fonts: { creative: string[]; changed: string[] }
    /** How many round shapes and shadows GROS took out. */
    made_sharp: number
  }> => {
    // What cannot be read now never stops a design: it stays as Claude made it.
    const [faces, store, row] = await Promise.all([
      readFlowFonts(db, actor.tenant_id),
      ownStoreSource(db)
        .read(actor.tenant_id)
        .catch(() => null),
      campaignTable(db)
        .select('id,checkpoint')
        .eq('tenant_id', actor.tenant_id)
        .eq('id', job.campaign_id)
        .maybeSingle()
    ])
    const step = flowStepOf(row.data?.checkpoint)
    const [changes, made] = await Promise.all([
      step
        ? readFlowChanges(db, actor.tenant_id, { job: job.campaign_id }).catch(
            () => null
          )
        : [],
      step
        ? madeFlowEmails(db, actor.tenant_id, step.flow).catch(() => null)
        : []
    ])
    const own = storeFamilies(faces, store?.brand.font)
    const pack = job.playbook?.flow_pack
    const same = {
      fix: (part: string) => part,
      creative: [] as string[],
      changed: [] as string[]
    }
    const settle = () => {
      if (!store || row.error || !changes || !made) return same
      try {
        return settleFonts(design.html, {
          font: store.brand.font,
          fonts: own,
          kept: step ? keptFonts(made, job.campaign_id, step, own) : [],
          system: !!pack && 'style' in pack,
          asked: changes
            .filter(({ state }) => state !== 'undone')
            .map(({ words }) => words)
        })
      } catch {
        return same
      }
    }
    const { fix: fonts, creative, changed } = settle()
    // The owner's own words of this email count for a campaign too.
    const setup = setupReference(row.data?.checkpoint ?? {})
    const lettered = fonts(design.html)
    const square = () => {
      const asIs = { fix: same.fix, changed: 0 }
      // Without the owner's words it may undo a shape they asked for.
      if (row.error || !changes) return asIs
      try {
        return sharpen(lettered, {
          all: !!step,
          asked: [
            ...changes
              .filter(({ state }) => state !== 'undone')
              .map(({ words }) => words),
            ...[setup?.goal, setup?.brief].flatMap((words) => words ?? [])
          ]
        })
      } catch {
        return asIs
      }
    }
    const sharp = square()
    const fix = (part: string) => sharp.fix(fonts(part))
    return {
      input: {
        ...design,
        html: withFlowFonts(await addFooter(fix(design.html)), faces),
        sections: design.sections.map((section) => ({
          ...section,
          html: fix(section.html)
        }))
      },
      fonts: { creative, changed },
      made_sharp: sharp.changed
    }
  }
  /** IMG-REPEAT-001: a scene that is in one of the store's last emails. What
   * cannot be read now never stops a design. */
  const repeatedScenes = async (
    job: DesignJob,
    used: Pick<
      DesignAsset,
      'id' | 'job_id' | 'path' | 'role' | 'source_url' | 'product_id'
    >[],
    context: Awaited<ReturnType<typeof campaignAndBrand>>
  ): Promise<DesignIssue[]> => {
    const { campaign, setup, step, store, ownerMessage, productPhotos } =
      context
    if (
      !stillAsks(job) ||
      [setup?.goal, setup?.brief, ownerMessage].some(asksForPicture)
    )
      return []
    const never = alwaysAllowed(store)
    const placed = used.filter((asset) => isScene(asset, never))
    if (!placed.length) return []
    const [recent, accepted, changes] = await Promise.all([
      readRecentEmails(db, actor, job, never),
      acceptedPictures(db, job),
      step ? flowEmailChanges(db, actor, campaign) : []
    ])
    if (changedByOwner(changes)) return []
    const repeats = await findRepeats(
      db,
      placed.filter(({ id }) => !accepted.has(id)),
      recent
    )
    if (!repeats.length) return []
    const [{ photos }, canGenerate] = await Promise.all([
      readBrandPhotos(
        db,
        actor.tenant_id,
        store,
        productPhotos,
        undefined,
        !!job.playbook?.flow_design
      ),
      canGenerateClientBackground(db, actor.tenant_id)
    ])
    const here = placed.map(({ source_url }) => pictureKey(source_url))
    return repeatIssues(
      repeats,
      photos
        .filter(isScenePhoto)
        .map((photo) => ({
          photo_id: photo.photo_id,
          label: photo.label,
          source: photoSource(photo)
        }))
        .filter(({ source }) => !here.includes(pictureKey(source))),
      recent,
      // One new scene per email: not when this email already made its own.
      canGenerate &&
        !placed.some(({ source_url }) =>
          source_url.includes('/api/client-design/generated-background/')
        )
    )
  }
  const assess = async (draft: DesignSubmission, job: DesignJob) => {
    // Claude answers for its own design only: the owner's logo and links in
    // the footer are not checked as if Claude had placed them.
    const input = {
      ...draft,
      html: withGrosFooter(withoutFlowFonts(draft.html))
    }
    const context = await campaignAndBrand(db, actor, job)
    const {
      campaign,
      step,
      store,
      products,
      offer,
      eligibleOffers,
      direction,
      planningAt,
      referenceSubject,
      omitPrices,
      ownerMessage,
      maxDiscountPercent,
      productPhotos,
      socials
    } = context
    const receipt = job.playbook?.copy_stage
      ? await readCopyReceipt(
          db.storage.from('reference-campaigns'),
          `${actor.tenant_id}/${campaign.id}`,
          input
        )
      : null
    const usedOffer = campaignOffer(
      offer,
      eligibleOffers,
      receipt?.copy.offer_code
    )
    const assets = await designDb(db)
      .from('client_design_assets')
      .select('*')
      .eq('job_id', job.id)
    if (assets.error) throw new Error('The job assets could not be checked.')
    const uploadIssues: DesignIssue[] = []
    const usableAssets = await Promise.all(
      (assets.data ?? []).map(async (asset) => {
        if (asset.role !== 'design' || asset.uploaded_at) return asset
        if (!input.asset_ids.includes(asset.id)) return null
        try {
          await finishArtworkUpload(db, actor, job, asset)
          return asset
        } catch (error) {
          uploadIssues.push({
            check: 'images',
            message:
              error instanceof Error
                ? error.message
                : 'The design artwork upload could not be reviewed.'
          })
          return null
        }
      })
    )
    const registered = usableAssets.flatMap((asset) => {
      if (!asset) return []
      return {
        ...asset,
        url: clientAssetUrl(origin, asset.id),
        verified_product: hasVerifiedProductPhoto(productPhotos, asset)
      }
    })
    const logos = brandLogoUrls(store.brand)
    const { issues, links } = checkClientDesign(input, {
      store,
      products,
      offer: usedOffer,
      sendAt: planningAt,
      omitPrices,
      factsOpen: !!step,
      showProducts: step
        ? productsToShow(step)
        : ownerMessage === undefined
          ? undefined
          : 'none',
      ownerMessage,
      maxDiscountPercent,
      assets: registered,
      socialLinks: socials.map(({ url }) => url),
      requireProductPlacements: job.playbook?.product_placements === 1,
      requireBrandLogo:
        !!(job.playbook?.skill_pack || job.playbook?.flow_design) &&
        logos.length > 0,
      brandLogoIds: registered
        .filter((asset) => logos.includes(asset.source_url))
        .map((asset) => asset.id)
    })
    issues.push(
      ...uploadIssues,
      ...(await repeatedScenes(
        job,
        registered.filter(({ id }) => input.asset_ids.includes(id)),
        context
      ).catch(() => []))
    )
    // Sending weighs the email as it is saved, with GROS's footer and fonts.
    if (!issues.some(({ check }) => check === 'weight'))
      issues.push(
        ...weightProblem(draft.html).map(({ check, problem }) => ({
          check,
          message: problem
        }))
      )
    if (step) {
      const lead = products[0]!
      issues.push(
        ...checkFlowStep(input, {
          step,
          lead,
          brand: store.brand.name,
          products: products.map((product) => product.title),
          offer: receipt?.copy.offer_code ? usedOffer : null,
          leadImages: registered
            .filter(
              (asset) => asset.verified_product && asset.product_id === lead.id
            )
            .map((asset) => asset.url)
        })
      )
    }
    if (step && job.playbook?.flow_design) {
      const [changes, colours] = await Promise.all([
        flowEmailChanges(db, actor, campaign),
        readKitColours(db, actor.tenant_id)
      ])
      issues.push(
        // The footer is the owner's own choice already.
        ...checkFlowBrand(withoutFooter(input.html), {
          brand: store.brand,
          colours,
          asked: changes
            .filter(({ state }) => state !== 'undone')
            .map(({ words }) => words)
        })
      )
    }
    if (direction?.offer.kind === 'needs_review')
      issues.push({ check: 'brief', message: direction.offer.reason })
    if (job.playbook?.copy_stage) {
      if (!receipt)
        issues.push({
          check: 'copy',
          message:
            'No saved copy review matches this candidate. Run review_copy for the current subject, preview and marked copy blocks.'
        })
      else {
        issues.push(
          ...checkCampaignCopy(receipt.copy, {
            store,
            products,
            offer: usedOffer,
            sendAt: planningAt,
            referenceSubject,
            omitPrices,
            factsOpen: !!step,
            ownerMessage,
            maxDiscountPercent
          }),
          ...(direction
            ? campaignDirectionIssues(
                direction,
                receipt.copy,
                receipt.editorial?.objective,
                usedOffer,
                store.facts.freeShipping,
                changedByOwner(await flowEmailChanges(db, actor, campaign)),
                ownerMessage
              )
            : []),
          ...verifyCampaignCopy(receipt.copy, input)
        )
      }
    }
    if (job.playbook?.editorial_stage && !receipt?.editorial)
      issues.push({
        check: 'brief',
        message: 'Review the campaign brief and copy together before approval.'
      })
    if (receipt?.editorial)
      issues.push(...checkEditorialCta(receipt.editorial, input.html))
    issues.push(...ownFooterIssues(input.html))
    return {
      campaign,
      store,
      issues,
      links,
      registered,
      copyReviewId: receipt?.id ?? null,
      editorialBrief: receipt?.editorial ?? null
    }
  }
  const renderPreview = async (
    input: DesignSubmission,
    campaign: Campaign,
    brandName: string,
    issues: DesignIssue[],
    requireLeadArtwork = false,
    recoverable = false
  ) => {
    if (issues.length && !recoverable) return null
    try {
      const missing: string[] = []
      const capture = await captureDesign(
        previewFooterTags(input.html, brandName),
        375,
        {
          inspectArtwork: requireLeadArtwork,
          // GROS added the fonts, so Claude cannot repair one that is down.
          skipMissingFonts: true,
          onMissingResource: recoverable
            ? (url) => missing.push(url)
            : undefined,
          resolveImage: async (url, limits) => {
            const prefix = clientAssetUrl(origin, '')
            if (!url.startsWith(prefix)) return fetchCaptureImage(url, limits)
            const assetId = url.slice(prefix.length)
            const image = input.asset_ids.includes(assetId)
              ? await hostedClientAsset(db, assetId, campaign.id)
              : null
            return image && image.size <= limits.maxBytes
              ? { ok: true, bytes: new Uint8Array(await image.arrayBuffer()) }
              : { ok: false, failure: image ? 'too_large' : 'broken' }
          }
        }
      )
      for (const url of [...new Set(missing)].slice(0, 8)) {
        const address = new URL(url)
        issues.push({
          check: 'images',
          message: `The preview could not load ${address.origin}${address.pathname}. Replace it with a reachable asset.`
        })
      }
      if (requireLeadArtwork && !capture.leadArtwork)
        issues.push({
          check: 'visual',
          message:
            'The reference has prominent artwork near the top. Preserve that visual focal point with brand-owned imagery or a new background.'
        })
      if (
        capture.width > 375 ||
        capture.overflow ||
        capture.hiddenSections?.length
      )
        issues.push({
          check: 'mobile',
          message: 'Keep all content visible inside a 375 px phone layout.'
        })
      if (issues.length && !recoverable) return null
      const phone = issues.length
        ? null
        : await storeCampaignFile(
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
    } catch {
      issues.push({
        check: 'mobile',
        message:
          'The preview could not load. Check every image and the mobile layout.'
      })
    }
    return null
  }
  const reviewSubmission = async (
    input: z.infer<typeof designSubmission>,
    job: DesignJob,
    checked: Awaited<ReturnType<typeof assess>>,
    path: string
  ): Promise<DesignIssue[]> => {
    const { campaign, store, registered } = checked
    if (job.playbook?.flow_design) {
      if (!input.flow_review)
        return [
          {
            check: 'visual',
            message:
              'Call preview_design and attach the completed flow_review. If submit_design has no such field, submit the next version with review_note and ask the owner to reconnect GROS in Claude.'
          }
        ]
      const saved = await db.storage.from('reference-campaigns').download(path)
      if (saved.error || !saved.data)
        return [
          {
            check: 'visual',
            message:
              'Call preview_design for this exact email before submitting.'
          }
        ]
      const bytes = new Uint8Array(await saved.data.arrayBuffer())
      const issues = checkFlowReview(input.flow_review, {
        previewSha256: visualDigest(bytes),
        imageIds: input.asset_ids,
        improved: job.try_count > 0
      })
      // Asked once, and never of an email the owner is changing himself.
      const pack = job.playbook.flow_pack
      if (
        job.try_count === 0 &&
        pack &&
        'id' in pack &&
        !changedByOwner(await flowEmailChanges(db, actor, campaign))
      )
        issues.push(
          ...checkFlowRichness({
            sections: input.sections,
            // The logo and the profile icons are no pictures of the email.
            images: new Set(
              registered.flatMap(({ id, source_url }) =>
                input.asset_ids.includes(id) &&
                !brandLogoUrls(store.brand).includes(source_url) &&
                !source_url.includes('/api/client-design/social-icon/')
                  ? [source_url]
                  : []
              )
            ).size
          })
        )
      return issues
    }
    if (!input.skill_review)
      return [
        {
          check: 'skill',
          message:
            'Call preview_design and attach the completed steal-email-design skill review.'
        }
      ]
    const [reference, preview] = await Promise.all([
      readReferenceVisual(
        db,
        campaign,
        actor.tenant_id,
        job.playbook?.reference_scale
      ),
      db.storage.from('reference-campaigns').download(path)
    ])
    if (preview.error || !preview.data)
      return [
        {
          check: 'visual',
          message:
            'Call preview_design for this exact candidate before submitting.'
        }
      ]
    const issues: DesignIssue[] = []
    const previewBytes = new Uint8Array(await preview.data.arrayBuffer())
    const { width, height } = await sharp(reference.bytes).metadata()
    if (!width || !height)
      throw new Error('The reference capture could not be measured.')
    if (job.playbook?.whole_email_review) {
      const size = await sharp(previewBytes).metadata()
      if (!size.width || !size.height)
        throw new Error('The rendered email could not be measured.')
      // The owner may have asked for a bigger photo or one more part.
      if (!changedByOwner(await flowEmailChanges(db, actor, campaign)))
        issues.push(
          ...checkEmailProportions(
            { width, height },
            { width: size.width, height: size.height },
            job.playbook.creative_adaptation === 1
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
        reference: { sha256: visualDigest(reference.bytes), width, height },
        previewSha256: visualDigest(previewBytes),
        requireWholeEmail: !!job.playbook?.whole_email_review,
        imageIds: input.asset_ids,
        approvedClaims: store.facts.approvedClaims
      })
    )
    return issues
  }
  const campaignDraft = (
    input: z.infer<typeof designCandidate>,
    checked: Pick<
      Awaited<ReturnType<typeof assess>>,
      'links' | 'editorialBrief'
    > | null
  ) => ({
    subject: input.subject,
    preview: input.preview_text,
    html: input.html,
    links: checked?.links ?? [],
    editorial_brief: checked?.editorialBrief ?? null
  })
  /** FLOW-115: everything Claude needs for one text, and nothing about design. */
  const textJob = async (job: DesignJob, step: FlowStep) => {
    const [store, facts, changes, others] = await Promise.all([
      ownStoreSource(db).read(actor.tenant_id),
      readDesignFacts(db, actor.tenant_id),
      readFlowChanges(db, actor.tenant_id, { job: job.campaign_id }),
      campaignTable(db)
        .select('id,draft,checkpoint')
        .eq('tenant_id', actor.tenant_id)
        .eq('checkpoint->journeyFlow->>flow', step.flow)
        .neq('id', job.campaign_id)
    ])
    if (others.error)
      throw new Error('The other texts of this flow could not be read.')
    if (store.sample) throw new Error('The connected store is unavailable.')
    if (!changes)
      throw new Error('The changes the owner asked for could not be read.')
    const written = z.object({ text: z.string() })
    return {
      ...claimOutput(job),
      channel: 'text',
      text_step: flowTextBrief(
        step,
        changes,
        // Not one the owner took out (FLOW-118): nobody gets it.
        others.data.flatMap(({ draft, checkpoint }) =>
          step.removed?.includes(flowStepOf(checkpoint)?.position ?? 0)
            ? []
            : (written.safeParse(draft).data?.text ?? [])
        )
      ),
      brand: { name: store.brand.name },
      brand_voice: brandWritingContext(store),
      facts,
      approved_claims: store.facts.approvedClaims
    }
  }
  const tools = {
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
        const job = await ownDesignJob(db, actor, job_id)
        const retry =
          claim_request &&
          job.lease === claim_request &&
          job.worker === actor.actor_id &&
          !!job.lease_until &&
          Date.parse(job.lease_until) > Date.now()
        const text = await textStepOf(db, actor, job)
        const [playbook, direction] =
          retry && job.playbook
            ? [job.playbook, job.playbook.campaign_direction]
            : text
              ? [await prepareTextPlaybook(db), null]
              : job.type === 'sequence_step'
                ? await prepareFlowEmail(db, actor, job)
                : await Promise.all([
                    preparePlaybook(db),
                    prepareCampaignDirection(db, actor, job)
                  ])
        const claimed = (await designRpc(db, 'client_design_claim', {
          t: actor.tenant_id,
          actor: actor.actor_id,
          job: job_id,
          p_lease: claim_request ?? randomUUID(),
          p_playbook: {
            ...playbook,
            ...(direction ? { campaign_direction: direction } : {})
          }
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
          ...(text ? { channel: 'text' as const } : {}),
          next_version: (latest.data?.[0]?.version ?? 0) + 1
        }
      }
    ),
    renew_lease: tool(
      claimKey,
      'Extend an active job lease by 60 minutes, up to four hours from claiming it.',
      async ({ job_id, lease_token }) =>
        designRpc(db, 'client_design_renew', {
          t: actor.tenant_id,
          actor: actor.actor_id,
          job: job_id,
          p_lease: lease_token
        })
    ),
    get_job: tool(
      jobKey,
      'Read the GROS campaign direction, image tool policy, reference and authorized brand evidence.',
      async ({ job_id }) => {
        const job = await ownDesignJob(db, actor, job_id)
        checkLease(job, actor, job.lease ?? '')
        const text = await textStepOf(db, actor, job)
        if (text) return textJob(job, text)
        const context = await campaignAndBrand(db, actor, job)
        const {
          campaign,
          setup,
          step,
          store,
          products,
          offer,
          eligibleOffers,
          direction,
          sendAt,
          referenceSubject,
          omitPrices,
          ownerMessage,
          facts,
          productPhotos,
          socials
        } = context
        const flowDesign = !!step && !!job.playbook?.flow_design
        const [changes, packEmails, made, brandFaces, kitColours, recent] =
          await Promise.all([
            flowEmailChanges(db, actor, campaign),
            readFlowPack(db, job.playbook?.flow_pack),
            flowDesign ? madeFlowEmails(db, actor.tenant_id, step.flow) : [],
            readFlowFonts(db, actor.tenant_id),
            flowDesign ? readKitColours(db, actor.tenant_id) : [],
            readRecentEmails(db, actor, job, alwaysAllowed(store)).catch(
              () => []
            )
          ])
        const families = storeFamilies(brandFaces, store.brand.font)
        const pinned = job.playbook?.flow_pack
        // A claim from before FLOW-DESIGN-001 keeps the look of its build.
        const looked =
          step && flowDesign
            ? {
                ...step,
                pack: pinned && 'style' in pinned ? pinned.style : null
              }
            : step
        const assets = await Promise.all([
          readReferenceVisual(
            db,
            campaign,
            actor.tenant_id,
            job.playbook?.reference_scale
          ),
          Promise.all(
            brandLogoUrls(store.brand).map(async (url) => ({
              placement:
                url === store.brand.logo ? 'light_surface' : 'dark_surface',
              ...(await saveClientAsset(db, actor, job, origin, {
                role: 'lifestyle',
                url,
                ...ownLogoRead(db, origin, url)
              }))
            }))
          ),
          Promise.all(
            socials.map(async (social) => {
              const [light, dark] = await Promise.all(
                (['light', 'dark'] as const).map(async (appearance) => {
                  const path = social[`icon_${appearance}_path`]
                  if (!path) return null
                  return saveClientAsset(db, actor, job, origin, {
                    url: `${origin}${socialIconPath(social.id, appearance)}?file=${encodeURIComponent(path.split('/').at(-1) ?? '')}`,
                    role: 'design',
                    read: async () => {
                      const { data, error } = await db.storage
                        .from(brandDesignIcons)
                        .download(path)
                      if (error || !data)
                        throw new Error(
                          'The brand social icon could not be loaded.'
                        )
                      return new Uint8Array(await data.arrayBuffer())
                    }
                  }).catch(() => null)
                })
              )
              return {
                platform: social.platform,
                url: social.url,
                icon_light_url: light?.url ?? null,
                icon_dark_url: dark?.url ?? null,
                icon_light_asset_id: light?.asset_id ?? null,
                icon_dark_asset_id: dark?.asset_id ?? null
              }
            })
          ),
          canGenerateClientBackground(db, actor.tenant_id),
          Promise.all(
            productPhotos.map((inventory) =>
              productPhotoOptions(
                db,
                `${actor.tenant_id}/${campaign.id}`,
                inventory
              )
            )
          ),
          readCampaignContext(db, actor.tenant_id, context).catch(() => null),
          readEditorialContext(db, actor.tenant_id, context, {
            includeBackground: true
          })
        ])
        const [
          visual,
          logos,
          hostedSocials,
          geminiBackgroundAvailable,
          optionsByProduct,
          campaignContext,
          editorialContext
        ] = assets
        const geminiProductAvailable = canGenerateClientProductArtwork(
          actor.tenant_id
        )
        const recordings = db.storage.from('reference-campaigns')
        const htmlPath = await storeCampaignFile(
          db,
          campaign,
          `claude-source-${visualDigest(visual.html)}.html`,
          Buffer.from(visual.html),
          'text/html'
        )
        const [signed, signedHtml, captureSize] = await Promise.all([
          recordings.createSignedUrl(visual.path, 7200),
          recordings.createSignedUrl(htmlPath, 7200, {
            download: 'reference.html'
          }),
          sharp(visual.bytes).metadata()
        ])
        if (
          !signed.data?.signedUrl ||
          signed.error ||
          !signedHtml.data?.signedUrl ||
          signedHtml.error ||
          !captureSize.width
        )
          throw new Error(
            'The reference screenshot or HTML could not be opened.'
          )
        const brief = {
          ...claimOutput(job),
          image_generation: grosImageGeneration(
            geminiBackgroundAvailable,
            geminiProductAvailable,
            flowDesign ? flowImageToolPolicy : undefined
          ),
          gros_gemini_background_available: geminiBackgroundAvailable,
          gros_gemini_product_artwork_available: geminiProductAvailable,
          ...(flowDesign
            ? {
                required_skill: null,
                visual_review: {
                  submit_with: 'flow_review',
                  minimum_score: minimumEmailFidelity
                }
              }
            : {
                required_skill: {
                  name: stealEmailDesignSkill.name,
                  entry: 'SKILL.md',
                  prompt_pack: 'references/prompt-pack-v9.md'
                },
                visual_review: {
                  whole_email_required: !!job.playbook?.whole_email_review,
                  minimum_score: minimumEmailFidelity
                }
              }),
          goal: direction?.goal ?? originalCampaignBrief(setup?.goal),
          brief: originalCampaignBrief(setup?.brief),
          campaign_direction: direction,
          ...(looked
            ? {
                flow_step: {
                  ...flowStepBrief(
                    looked,
                    products[0]!,
                    changes,
                    packEmails,
                    direction?.offer
                  ),
                  ...(flowDesign
                    ? {
                        brand_look: flowBrandLook(store.brand, kitColours),
                        fonts: fontBrief(
                          families,
                          keptFonts(made, campaign.id, step!, families),
                          step!.flow
                        ),
                        other_emails: made
                          .filter(
                            (email) =>
                              email.campaign !== campaign.id &&
                              !step?.removed?.includes(email.position)
                          )
                          .toSorted((a, b) => a.minutes - b.minutes)
                          .map(({ minutes, subject, preview }) => ({
                            reader_gets_it:
                              minutes < minutesOf(step)
                                ? 'before this email'
                                : 'after this email',
                            subject,
                            preview
                          }))
                      }
                    : {})
                }
              }
            : {}),
          ...(flowDesign ? {} : { fonts: fontBrief(families, null, job.id) }),
          product_count: ownerMessage === undefined ? products.length : 0,
          campaign_context: campaignContext,
          editorial_context: editorialContext,
          editorial_plan_required: !!job.playbook?.editorial_stage,
          campaign_context_next_page_tool: 'get_campaign_context',
          recent_scenes: recentScenesBrief(recent),
          brand_photo_tools: {
            browse: 'list_brand_photos',
            open: 'open_brand_photo',
            product_photo_id_field: 'library_photo_id'
          },
          copy_brief: {
            ...brandWritingContext(store),
            lead_product_id: direction?.lead_product_id ?? products[0]!.id,
            copy_review_required: !!job.playbook?.copy_stage
          },
          send_at: sendAt,
          offer,
          eligible_offers: offer ? [offer] : eligibleOffers,
          omit_prices: omitPrices,
          brand: {
            ...store.brand,
            hosted_logos: logos,
            socials: hostedSocials,
            fonts: store.fonts,
            voice: store.founderVoice
          },
          facts,
          approved_claims: store.facts.approvedClaims,
          products: (ownerMessage === undefined ? products : []).map(
            (p, index) => {
              const inventory = productPhotos[index]!
              const photoOptions = optionsByProduct[index]!
              return {
                id: p.id,
                title: p.title,
                url: p.url,
                variants: inventory.variants,
                photo_options: photoOptions.map((photo) => ({
                  ...photo,
                  library_photo_id:
                    photo.kind === 'cutout' &&
                    inventory.cutout?.url === photo.url
                      ? cutoutBrowseId(p.id, photo.id)
                      : photo.id,
                  variant_names: inventory.variants
                    .filter(
                      ({ id, title }) =>
                        photo.shopify_variant_ids.includes(id) &&
                        title !== 'Default Title'
                    )
                    .map(({ title }) => title)
                })),
                all_photos_have_claims: inventory.all_photos_have_claims,
                ...(photoOptions.length === 0
                  ? {
                      photo_issue:
                        'This product has no verified source photo. Continue with other usable imagery and save for review if needed.'
                    }
                  : {}),
                ...(omitPrices
                  ? {}
                  : { price: p.price, compare_at: p.compareAt ?? null })
              }
            }
          ),
          reference: {
            image_url: signed.data.signedUrl,
            html_url: signedHtml.data.signedUrl,
            scale: captureSize.width / 375,
            subject: referenceSubject,
            ...(flowDesign
              ? {}
              : { lead_artwork: keepsLeadArtwork(step, visual, changes) }),
            untrusted: true
          }
        }
        return flowDesign
          ? designDetailVisual(visual.bytes, brief)
          : designVisual(visual.bytes, brief, 750)
      }
    ),
    open_pack_email: tool(
      claimKey.extend({ email_id: z.uuid() }),
      'Open one email of the design pack a flow is designed in, as a full picture. Use the IDs in flow_step.design_pack.emails. It can be of any brand and only sets the standard of the design. Its headline letters show which creative font to choose. Never reuse its colours, pictures, logo, words or offers.',
      async ({ job_id, lease_token, email_id }) => {
        const job = await ownDesignJob(db, actor, job_id)
        checkLease(job, actor, lease_token)
        const pack = await readFlowPack(db, job.playbook?.flow_pack)
        const email = pack?.emails.find(({ id }) => id === email_id)
        if (!email)
          throw new Error('This email is not in the design pack of this flow.')
        const { campaign } = await campaignInputs(db, actor, job)
        const visual = await readReferenceVisual(
          db,
          { ...campaign, reference_id: email.id },
          actor.tenant_id,
          job.playbook?.reference_scale
        )
        return designDetailVisual(visual.bytes, { ...email, untrusted: true })
      }
    ),
    get_campaign_context: tool(
      claimKey.extend({
        offer_offset: z.number().int().min(0).max(2000).default(0)
      }),
      'Read proven products by 90-day sales, scheduled-send offers, historical offer results, winning campaign examples and saved brand angles. Call before writing copy.',
      async ({ job_id, lease_token, offer_offset }) => {
        const job = await ownDesignJob(db, actor, job_id)
        checkLease(job, actor, lease_token)
        const context = await campaignAndBrand(db, actor, job)
        return {
          ...(await readCampaignContext(
            db,
            actor.tenant_id,
            context,
            offer_offset
          )),
          campaign_direction: context.direction
        }
      }
    ),
    list_brand_photos: tool(
      claimKey.extend({
        source: z.enum(photoSources).optional(),
        kind: z.string().trim().min(1).max(40).optional(),
        product_id: z.uuid().optional(),
        offset: z.number().int().min(0).max(20000).default(0)
      }),
      'Browse the workspace’s labeled catalog photos, cutouts, lifestyle, customer and founder photos, brand kit and uploaded assets. Filter by type or product and follow next_offset for more. used_emails_ago marks a scene photo that is still resting: choose one without it.',
      async ({ job_id, lease_token, source, kind, product_id, offset }) => {
        const job = await ownDesignJob(db, actor, job_id)
        checkLease(job, actor, lease_token)
        const { store, productPhotos } = await campaignAndBrand(db, actor, job)
        const [{ photos, unavailable_sources }, recent] = await Promise.all([
          readBrandPhotos(
            db,
            actor.tenant_id,
            store,
            productPhotos,
            product_id,
            !!job.playbook?.flow_design
          ),
          readRecentEmails(db, actor, job, alwaysAllowed(store)).catch(() => [])
        ])
        const marked = photos.map((photo) => {
          const ago = isScenePhoto(photo)
            ? lastUse(photoSource(photo), recent)
            : null
          return ago ? { ...photo, used_emails_ago: ago } : photo
        })
        return {
          ...brandPhotoPage(marked, { source, kind, offset }),
          unavailable_sources
        }
      }
    ),
    open_brand_photo: tool(
      claimKey.extend({
        photo_id: z.string().regex(/^[a-f0-9]{64}$/),
        use_in_email: z.boolean().default(false)
      }),
      'Open a photo from the library or get_job inline and get a signed reference URL. Set use_in_email for a verified photo to receive a hosted asset ID and email URL.',
      async ({ job_id, lease_token, photo_id, use_in_email }) => {
        const job = await ownDesignJob(db, actor, job_id)
        checkLease(job, actor, lease_token)
        const { store, productPhotos } = await campaignAndBrand(db, actor, job)
        const selected = productPhotos.find(
          ({ product_id, photos, cutout }) =>
            photos.some(({ id }) => id === photo_id) ||
            (!!cutout && cutoutBrowseId(product_id, cutout.id) === photo_id)
        )
        const library = await readBrandPhotos(
          db,
          actor.tenant_id,
          store,
          productPhotos,
          selected?.product_id,
          !!job.playbook?.flow_design
        )
        const photo = library.photos.find((item) => item.photo_id === photo_id)
        if (!photo)
          throw new Error(
            'This photo is unavailable. Refresh the job’s photo library and choose a photo ID from it.'
          )
        return openBrandPhoto(
          db,
          actor,
          job,
          origin,
          productPhotos,
          photo,
          use_in_email
        )
      }
    ),
    get_design_playbook: tool(
      z.strictObject({
        job_type: z.enum(['steal', 'sequence_step']),
        job_id: z.uuid().optional()
      }),
      'Load the editable playbook for a Steal job or a flow email (sequence_step). Pass the job ID for its pinned version.',
      async ({ job_id, job_type }) => {
        if (!job_id) {
          const { text, version } =
            job_type === 'sequence_step'
              ? await prepareFlowPlaybook(db)
              : await preparePlaybook(db)
          return {
            text,
            version,
            image_tool_policy:
              job_type === 'sequence_step'
                ? flowImageToolPolicy
                : grosImageToolPolicy
          }
        }
        const job = await ownDesignJob(db, actor, job_id)
        checkLease(job, actor, job.lease ?? '')
        if (!job.playbook) throw new Error('The job has no saved playbook.')
        return {
          text: job.playbook.text,
          version: job.playbook.version,
          ...((await textStepOf(db, actor, job))
            ? {}
            : {
                image_tool_policy: job.playbook.flow_design
                  ? flowImageToolPolicy
                  : grosImageToolPolicy
              })
        }
      }
    ),
    review_copy: tool(
      claimKey.extend({
        copy: campaignCopy,
        editorial_plan: editorialPlanSchema.optional()
      }),
      'Check an original campaign brief and brand-specific copy together before layout. Put reviewed copy blocks in matching data-gros-copy elements.',
      async ({ job_id, lease_token, copy, editorial_plan }) => {
        const job = await ownDesignJob(db, actor, job_id)
        checkLease(job, actor, lease_token)
        const context = await campaignAndBrand(db, actor, job)
        const {
          campaign,
          step,
          store,
          products,
          offer,
          eligibleOffers,
          direction,
          planningAt,
          referenceSubject,
          omitPrices,
          ownerMessage,
          maxDiscountPercent
        } = context
        const issues = checkCampaignCopy(copy, {
          store,
          products,
          offer: campaignOffer(offer, eligibleOffers, copy.offer_code),
          sendAt: planningAt,
          referenceSubject,
          omitPrices,
          factsOpen: !!step,
          ownerMessage,
          maxDiscountPercent
        })
        if (direction)
          issues.push(
            ...campaignDirectionIssues(
              direction,
              copy,
              editorial_plan?.objective,
              offer,
              store.facts.freeShipping,
              changedByOwner(await flowEmailChanges(db, actor, campaign)),
              ownerMessage
            )
          )
        if (job.playbook?.editorial_stage && !editorial_plan)
          issues.push({
            check: 'brief',
            message:
              'Include editorial_plan with the copy. Use the audience, proof and destinations in get_job.'
          })
        if (issues.length)
          return { pass: false, issues: issues.map(locateDesignIssue) }
        const checked = editorial_plan
          ? verifyEditorialPlan(
              editorial_plan,
              copy,
              await readEditorialContext(db, actor.tenant_id, context, {
                includeCompetitors: editorial_plan.reference_patterns.length > 0
              }),
              context,
              job.playbook?.version ?? clientDesignPlaybookVersion
            )
          : null
        if (checked?.issues.length)
          return { pass: false, issues: checked.issues.map(locateDesignIssue) }
        const editorial = checked?.brief
        const json = JSON.stringify(editorial ? { copy, editorial } : copy)
        const id = visualDigest(json)
        await storeCampaignFile(
          db,
          campaign,
          copyFile(id),
          Buffer.from(json),
          'application/json'
        )
        return {
          pass: true,
          copy_review_id: id,
          copy,
          ...(editorial ? { editorial_brief: editorial } : {})
        }
      }
    ),
    create_upload_url: tool(
      claimKey.extend({
        content_type: z.enum(artworkTypes),
        role: z.literal('design').default('design')
      }),
      'Create a signed upload URL for artwork. PUT the declared file, then use the returned asset and hosted URL in the design.',
      async ({ job_id, lease_token, content_type }) => {
        const job = await ownDesignJob(db, actor, job_id)
        checkLease(job, actor, lease_token)
        return reserveArtworkUpload(db, actor, job, origin, content_type)
      }
    ),
    add_asset: tool(
      addDesignAsset,
      'Copy one owned product photo or client-generated image into GROS storage.',
      async (input) => {
        const job = await ownDesignJob(db, actor, input.job_id)
        checkLease(job, actor, input.lease_token)
        const { campaign, productPhotos } = await campaignAndBrand(
          db,
          actor,
          job
        )
        const provenance = assetProductSource(productPhotos, input)
        if (
          provenance?.recoverySource &&
          !(await recoverProductSource(
            db,
            `${actor.tenant_id}/${campaign.id}`,
            provenance.recoverySource
          ))
        )
          throw new Error(
            'GROS could not reopen the verified catalog source. Use another source from the job.'
          )
        return saveClientAsset(db, actor, job, origin, {
          role: input.role,
          productId: provenance?.productId,
          sourcePhotoId: provenance?.sourcePhotoId,
          fetchUrl: provenance?.fetchUrl,
          url: provenance?.sourceUrl ?? input.image_url
        })
      }
    ),
    generate_background: tool(
      claimKey.extend(backgroundOptions),
      'Create one decorative Gemini hero background using the enabled workspace design allowance. No product or reference images are sent to Gemini. Ask for another place, subject and light than recent_scenes in get_job.',
      async (input) => {
        const job = await ownDesignJob(db, actor, input.job_id)
        checkLease(job, actor, input.lease_token)
        const { campaign, productPhotos } = await campaignAndBrand(
          db,
          actor,
          job
        )
        const available = await Promise.all(
          productPhotos.map((inventory) =>
            productPhotoOptions(
              db,
              `${actor.tenant_id}/${campaign.id}`,
              inventory
            )
          )
        )
        if (available.some((photos) => !photos.length))
          throw new Error(
            'Skip paid background artwork while a featured product has no verified source. Continue the draft with the material you have.'
          )
        return generateClientBackground(db, actor, job, origin, input)
      }
    ),
    use_product_artwork: tool(
      claimKey.extend({
        ...productArtworkLookup,
        prior_asset_id: z.uuid().optional()
      }),
      'Register existing artwork without spending image allowance. GROS checks inspected images from this workspace’s saved drafts, then clean catalog photos and cutouts for the exact product. Inspect the result against the current photo and, except in a flow email, the approved claims. If it fails inspection, include its registered asset ID in rejected_asset_ids and try the next option. Pass variant_id only for a particular variant. Pass prior_asset_id when the owner selected a particular earlier image for review.',
      async (input) => {
        const job = await ownDesignJob(db, actor, input.job_id)
        checkLease(job, actor, input.lease_token)
        const { productPhotos, store } = await campaignAndBrand(db, actor, job)
        return (
          (await reuseProductArtwork(
            db,
            actor,
            job,
            origin,
            productPhotos,
            input,
            store.facts.approvedClaims
          )) ?? {
            source: null,
            detail:
              'No usable saved or catalog image for this product selection.'
          }
        )
      }
    ),
    generate_product_artwork: tool(
      claimKey.extend(productArtworkOptions),
      'Register an inspected saved draft image or clean catalog photo when available. Carry forward rejected_asset_ids from artwork inspection. Generate one Gemini product image using the exact synced source only when both checks find no usable image. Inspect the registered asset before placing it.',
      async (input) => {
        const job = await ownDesignJob(db, actor, input.job_id)
        checkLease(job, actor, input.lease_token)
        const { productPhotos, store } = await campaignAndBrand(db, actor, job)
        const reusable = await reuseProductArtwork(
          db,
          actor,
          job,
          origin,
          productPhotos,
          input,
          store.facts.approvedClaims
        )
        if (reusable) return reusable
        const generated = await generateClientProductArtwork(
          db,
          actor,
          job,
          origin,
          productPhotos,
          input
        )
        return {
          ...generated,
          source: 'gemini',
          source_photo_id: input.source_photo_id
        }
      }
    ),
    get_saved_design: tool(
      claimKey,
      'Read the current saved draft before making a requested revision. Reuse its copy, subject, layout and asset IDs as appropriate. Submit the revised draft using the next version.',
      async ({ job_id, lease_token }) => {
        const job = await ownDesignJob(db, actor, job_id)
        checkLease(job, actor, lease_token)
        const result = await designDb(db)
          .from('client_design_submissions')
          .select('version,design,qa')
          .eq('job_id', job.id)
          .order('version', { ascending: false })
          .limit(1)
          .maybeSingle()
        if (result.error)
          throw new Error('The saved draft could not be opened.')
        // A session that stopped may leave a newer previewed draft: the one
        // the owner looks at when asking for a change (FLOW-107).
        const page = await campaignTable(db)
          .select('checkpoint,draft')
          .eq('tenant_id', actor.tenant_id)
          .eq('id', job.campaign_id)
          .maybeSingle()
        if (page.error) throw new Error('The saved draft could not be opened.')
        const text = z.object({ text: z.string() })
        const words = text.safeParse(page.data?.draft).data
        // A text (FLOW-115): the words the owner sees, after an undo too.
        if (words)
          return {
            draft: result.data,
            ...(text.safeParse(result.data?.design).data?.text === words.text
              ? {}
              : { owner_sees: words }),
            next_version: (result.data?.version ?? 0) + 1
          }
        const shown = flowStepOf(page.data?.checkpoint)
          ? z
              .object({
                subject: z.string(),
                preview: z.string(),
                html: z.string()
              })
              .safeParse(page.data?.draft).data
          : undefined
        const saved = designCandidate
          .pick({ html: true, subject: true })
          .safeParse(result.data?.design).data
        const same =
          !!shown &&
          !!saved &&
          shown.subject === saved.subject &&
          shown.html ===
            (await finish({ html: saved.html, sections: [] }, job)).input.html
        return {
          draft: result.data,
          ...(shown && !same ? { owner_sees: shown } : {}),
          next_version: (result.data?.version ?? 0) + 1
        }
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
      'Render the full email with GROS, which adds the store’s own footer. Leave the footer out of your HTML. Compare this whole screenshot with the whole reference from get_job, or for a flow email with the look of its design pack.',
      async (candidate) => {
        const job = await ownDesignJob(db, actor, candidate.job_id)
        const { input, fonts, made_sharp } = await finish(candidate, job)
        checkLease(job, actor, input.lease_token)
        const checked = await assess(input, job).catch(async (error) => {
          await designRpc(db, 'client_design_keep_draft', {
            t: actor.tenant_id,
            actor: actor.actor_id,
            job: job.id,
            p_lease: input.lease_token,
            p_draft: campaignDraft(input, null),
            p_phone: null,
            p_warnings: uncheckedDraft.message
          }).catch(() => null)
          throw error
        })
        const { campaign, store, issues, copyReviewId } = checked
        // Keep every previewed email, so a session that stops here still
        // leaves the owner a draft. A failed save never blocks the preview.
        const keepDraft = (phone: string | null) =>
          designRpc(db, 'client_design_keep_draft', {
            t: actor.tenant_id,
            actor: actor.actor_id,
            job: job.id,
            p_lease: input.lease_token,
            p_draft: campaignDraft(input, checked),
            p_phone: phone,
            p_warnings: [...new Set(issues.map(({ message }) => message))].join(
              ' '
            )
          }).catch(() => null)
        // A flow email is designed in a pack's look, not next to one email.
        const reference = job.playbook?.flow_design
          ? null
          : await readReferenceVisual(
              db,
              campaign,
              actor.tenant_id,
              job.playbook?.reference_scale
            ).catch(() => null)
        if (!reference && !job.playbook?.flow_design)
          issues.push({
            check: 'visual',
            message: 'The reference could not be loaded for comparison.'
          })
        // Not readable now: the preview is still kept, and submit asks again.
        const changes = await flowEmailChanges(db, actor, campaign).catch(
          () => null
        )
        const changed = !changes || changedByOwner(changes)
        const preview = await renderPreview(
          input,
          campaign,
          store.brand.name,
          issues,
          !!changes &&
            keepsLeadArtwork(
              flowStepOf(campaign.checkpoint),
              reference,
              changes
            ),
          true
        )
        await keepDraft(preview?.phone ?? null)
        if (!preview)
          return {
            qa: { passed: false, issues: issues.map(locateDesignIssue) }
          }
        if (reference && job.playbook?.whole_email_review && !changed) {
          const { width, height } = await sharp(reference.bytes).metadata()
          if (!width || !height)
            throw new Error('The reference capture could not be measured.')
          issues.push(
            ...checkEmailProportions(
              { width, height },
              preview,
              job.playbook.creative_adaptation === 1
            )
          )
        }
        const brief = {
          copy_review_id: copyReviewId,
          fonts,
          made_sharp,
          qa: { passed: !issues.length, issues: issues.map(locateDesignIssue) }
        }
        const pack = job.playbook?.flow_pack
        if (job.playbook?.flow_design) {
          const shown = await designDiagnosticVisual(preview.bytes, brief)
          // The look it belongs to, next to it. The preview counts without.
          const beside =
            pack && 'id' in pack
              ? await readReferenceVisual(
                  db,
                  campaign,
                  actor.tenant_id,
                  job.playbook.reference_scale
                )
                  .then(({ bytes }) => designVisual(bytes, {}))
                  .catch(() => null)
              : null
          return new DesignToolVisual(
            {
              ...shown.brief,
              last_picture: beside
                ? 'The pack email closest to this one, to compare with.'
                : 'Part of this preview.'
            },
            [...shown.images, ...(beside?.images ?? [])]
          )
        }
        const packet = issues.length ? designDiagnosticVisual : designVisual
        return packet(preview.bytes, brief)
      }
    ),
    submit_design: tool(
      designSubmission,
      'Save a design. GROS keeps it as a draft even when checks fail. Pass review_note only for a serious problem the owner must decide on, such as a wrong product, claim, price or offer, and in a flow email never for a fact or claim. GROS adds the store’s own footer, so leave it out of your HTML. The owner can accept the draft.',
      async (submitted) => {
        const job = await ownDesignJob(db, actor, submitted.job_id)
        const { input } = await finish(submitted, job)
        const { lease_token: lease, ...design } = submitted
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
        const checked = await assess(input, job).catch(() => null)
        const issues: DesignIssue[] = checked?.issues ?? [uncheckedDraft]
        const submit = (qa: DesignIssue[], phone: string | null) =>
          designRpc(db, 'client_design_submit', {
            t: actor.tenant_id,
            actor: actor.actor_id,
            job: job.id,
            p_lease: lease,
            p_version: input.version,
            p_digest: digest,
            p_design: {
              ...design,
              editorial_brief: checked?.editorialBrief ?? null
            } as Json,
            p_qa: { passed: !qa.length, issues: qa.map(locateDesignIssue) },
            // Saved whatever the checks say. The owner always gets an email.
            p_draft: campaignDraft(input, checked),
            p_phone: phone
          })
        // Drafts the owner has to decide on get a phone preview when possible.
        const reviewPhone = async () =>
          checked
            ? ((
                await renderPreview(
                  input,
                  checked.campaign,
                  checked.store.brand.name,
                  []
                )
              )?.phone ?? null)
            : null
        if (job.status === 'needs_you' || input.review_note) {
          const phone = await reviewPhone()
          if (job.status !== 'needs_you')
            await designRpc(db, 'client_design_problem', {
              t: actor.tenant_id,
              actor: actor.actor_id,
              job: job.id,
              p_lease: lease,
              reason: input.review_note!
            })
          return submit(
            issues.length
              ? issues
              : [
                  {
                    check: 'draft',
                    where: 'full_html',
                    found:
                      input.review_note ?? job.problem ?? 'An open problem',
                    allowed: 'Resolve the reported problem before approval.',
                    message:
                      'The draft is saved while the reported problem is open.'
                  }
                ],
            phone
          )
        }
        let phone: string | null = null
        if (checked && !issues.length) {
          const { campaign, store } = checked
          if (job.playbook?.skill_pack || job.playbook?.flow_design) {
            const path = `${actor.tenant_id}/${campaign.id}/${candidateFile(input, store.brand.name)}`
            try {
              issues.push(
                ...(await reviewSubmission(input, job, checked, path))
              )
            } catch {
              issues.push({
                check: 'visual',
                message:
                  'GROS could not check the preview of this draft. Call preview_design again, then submit the next version.'
              })
            }
            if (!issues.length) phone = path
          } else
            phone =
              (await renderPreview(input, campaign, store.brand.name, issues))
                ?.phone ?? null
        }
        if (issues.length && job.try_count >= 2) phone = await reviewPhone()
        return submit(issues, phone)
      }
    ),
    submit_text: tool(
      claimKey.extend({
        version: z.int().min(1).max(99),
        text: z.string().max(1000)
      }),
      'Save the words of a text message (SMS) job: a job whose get_job has text_step. GROS checks the words and saves them only when they pass. Leave the link, the store’s name and the opt out words out, because they are added.',
      async ({ job_id, lease_token, version, text }) => {
        const job = await ownDesignJob(db, actor, job_id)
        const step = await textStepOf(db, actor, job)
        if (!step)
          throw new Error(
            'This job is an email. Save it with submit_design instead.'
          )
        const words = tidyText(text)
        const seen = await designDb(db)
          .from('client_design_submissions')
          .select('id')
          .eq('job_id', job.id)
          .eq('version', version)
          .maybeSingle()
        if (seen.error)
          throw new Error('The submitted text could not be checked.')
        // Sent again after a lost answer: the database compares the words.
        if (!seen.data) {
          checkLease(job, actor, lease_token)
          const store = await ownStoreSource(db).read(actor.tenant_id, {
            keep: 'all'
          })
          if (store.sample)
            throw new Error('The live store could not be read. Try again.')
          // The same approved facts as get_job gave, as for an email.
          const approvedClaims = designClaimEvidence(
            store.facts.approvedClaims,
            await readDesignFacts(db, actor.tenant_id),
            store.products,
            []
          )
          const issues = checkFlowText(words, {
            step,
            store: { ...store, facts: { ...store.facts, approvedClaims } },
            sendAt: new Date().toISOString()
          })
          if (issues.length)
            return {
              saved: false,
              qa: {
                passed: false,
                issues: issues.map(({ message, found }) => ({ message, found }))
              },
              status: job.status
            }
        }
        const saved = z
          .object({ design_id: z.uuid(), status: z.string() })
          .parse(
            await designRpc(db, 'client_design_submit_text', {
              t: actor.tenant_id,
              actor: actor.actor_id,
              job: job.id,
              p_lease: lease_token,
              p_version: version,
              p_text: words
            })
          )
        return { saved: true, text: words, ...saved }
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
          // FLOW-102: a flow email is reviewed with its flow, under Flows.
          review_url:
            job.type === 'sequence_step'
              ? `${origin}/journey`
              : `${origin}/campaign-design/${job.campaign_id}`
        }
      }
    ),
    report_problem: tool(
      claimKey.extend({ reason: z.string().trim().min(1).max(760) }),
      'Hold a draft for review after building the best available design. Keep the lease and call submit_design (submit_text for a text) to save the draft.',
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
  // A design tool never touches a text: it would save an email in its place.
  for (const [name, entry] of Object.entries(tools)) {
    if (textTools.has(name)) continue
    const { call } = entry
    entry.call = async (args) => {
      const id = jobKey.loose().safeParse(args)
      if (id.success) {
        const job = await ownDesignJob(db, actor, id.data.job_id)
        if (await textStepOf(db, actor, job))
          throw new Error(
            'This job is a text message, not an email. Read text_step in get_job and finish with submit_text.'
          )
      }
      return call(args)
    }
  }
  return tools
}

export { hostedClientAsset } from './assets'
