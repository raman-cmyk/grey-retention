import 'server-only'
import { z } from 'zod'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { generateV9Image } from '@/features/email-replica/v9/nano-banana'
import {
  downloadClientImage,
  normalizeClientImage,
  saveClientAsset
} from './assets'
import { backgroundOptions, requireImageSkill } from './background'
import {
  productArtworkLookup,
  wasGeneratedArtworkRejected
} from './reusable-product-artwork'
import type { ProductPhoto, readClientProductPhotos } from './product-photos'
import type { ClientDesignDb, DesignActor, DesignJob } from './store'

export const productArtworkOptions = {
  ...backgroundOptions,
  ...productArtworkLookup,
  source_photo_id: z.string().regex(/^[0-9a-f]{64}$/),
  label_text: z.array(z.string().trim().min(1).max(160)).max(16).default([])
}

export const canGenerateClientProductArtwork = (tenantId: string) =>
  Boolean(process.env.GEMINI_API_KEY?.trim()) &&
  (process.env.GROS_CLIENT_DESIGN_GEMINI_PRODUCT_TENANTS ?? '')
    .split(',')
    .some((id) => id.trim() === tenantId)

function productReference(
  inventory: Awaited<ReturnType<typeof readClientProductPhotos>>,
  productId: string,
  sourcePhotoId: string,
  variantId?: string
): ProductPhoto {
  const photo = inventory
    .find((entry) => entry.product_id === productId)
    ?.photos.find((entry) => entry.id === sourcePhotoId)
  if (
    !photo ||
    (variantId && !photo.shopify_variant_ids.includes(variantId)) ||
    photo.blank ||
    photo.visual_label?.otherProducts ||
    photo.visual_label?.packaging === 'absent' ||
    photo.visual_label?.view === 'group' ||
    photo.kind === 'logo'
  )
    throw new Error(
      'Choose an exact synced photo of this job’s selected product showing its packaging.'
    )
  return photo
}

export async function generateClientProductArtwork(
  db: ClientDesignDb,
  actor: DesignActor,
  job: DesignJob,
  origin: string,
  inventory: Awaited<ReturnType<typeof readClientProductPhotos>>,
  input: z.infer<z.ZodObject<typeof productArtworkOptions>>
) {
  if (!canGenerateClientProductArtwork(actor.tenant_id))
    throw new Error(
      'GROS Gemini product artwork is unavailable for this workspace.'
    )
  requireImageSkill(job, input)
  const photo = productReference(
    inventory,
    input.product_id,
    input.source_photo_id,
    input.variant_id
  )
  const recorded = photo.visual_label?.packagingText
  const label = recorded?.length ? recorded : input.label_text
  if (!label.length)
    throw new Error(
      'Read the exact packaging text from the synced photo before requesting artwork.'
    )
  const [wide, tall] = input.aspect_ratio.split(':').map(Number)
  const url = `${origin}/api/client-design/generated-product/${job.id}/${input.product_id}`
  if (
    await wasGeneratedArtworkRejected(
      db,
      actor,
      job,
      origin,
      input.product_id,
      input.rejected_asset_ids ?? [],
      url
    )
  )
    throw new Error('The existing GROS Gemini image failed inspection.')
  // Reuse the registered asset. If a request was already billed or held
  // without a saved image, the ledger blocks a second paid dispatch.
  return saveClientAsset(db, actor, job, origin, {
    url,
    role: 'generated',
    productId: input.product_id,
    sourcePhotoId: photo.id,
    read: async () => {
      const source = await normalizeClientImage(
        await downloadClientImage(photo.url)
      )
      const { image } = await generateV9Image(
        {
          tenant: actor.tenant_id,
          group: { kind: 'reference-email', id: job.campaign_id },
          reconcileUnreportedUsage: true,
          operationId: `ai:client-design:gemini-product:${job.id}:${input.product_id}`,
          owned: new Map([
            [
              photo.id,
              {
                mediaType: source.contentType,
                base64: source.data.toString('base64')
              }
            ]
          ]),
          art: {
            slot_id: 'product',
            mode: 'edit_with_reference',
            reference_photo_ids: [photo.id],
            aspect_ratio: input.aspect_ratio,
            prompt:
              input.prompt +
              '\nKeep the entire exact product visible. Exclude additional products, promotional callouts, watermarks, and text outside the real packaging.',
            safe_area: 'Leave room around the exact product',
            subject_size: 'Keep the complete product and its packaging in view',
            label_text: label,
            must_not: [
              'New lettering',
              'Promotional callouts',
              'Other products'
            ],
            check_after: ['Exact product and label', 'No unapproved claims'],
            crop_plan: {
              slot_box_px: { w: 750, h: Math.round((750 * tall!) / wide!) },
              zoom: 1,
              focal_point: { x: 0.5, y: 0.5 },
              fade_edge: null,
              note: ''
            }
          }
        },
        {
          ledger: new SupabaseBudgetLedger(db),
          fetch: (url, options) =>
            fetch(url, {
              ...options,
              signal: AbortSignal.any([
                AbortSignal.timeout(90_000),
                ...(options?.signal ? [options.signal] : [])
              ])
            })
        }
      )
      return Buffer.from(image.base64, 'base64')
    }
  })
}
