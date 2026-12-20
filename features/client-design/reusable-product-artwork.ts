import 'server-only'
import { z } from 'zod'
import {
  ClientImageUnavailable,
  clientAssetBucket,
  clientAssetUrl,
  saveClientAsset
} from './assets'
import {
  canPlaceProductPhoto,
  type ProductInventory,
  type ProductPhoto
} from './product-photos'
import {
  designDb,
  type ClientDesignDb,
  type DesignActor,
  type DesignJob
} from './store'

export const productArtworkLookup = {
  product_id: z.uuid(),
  variant_id: z.string().min(1).max(120).optional()
}

const savedArtwork = z.object({
  asset_ids: z.array(z.uuid()),
  skill_review: z.object({
    content_flags: z.array(z.string()).default([]),
    images: z.array(
      z.object({
        asset_id: z.uuid(),
        inspected_at_render_size: z.boolean(),
        promotional_text: z.array(z.string())
      })
    )
  })
})
const savedQa = z.object({ issues: z.array(z.object({ check: z.string() })) })

const normalizeClaim = (text: string) =>
  text.toLowerCase().replace(/\s+/g, ' ').trim()

export function inspectedProductAssets(
  submission: { design: unknown; qa: unknown },
  approvedClaims: readonly string[] = [],
  reviewAssetId?: string
) {
  const design = savedArtwork.safeParse(submission.design)
  const qa = savedQa.safeParse(submission.qa)
  if (
    !design.success ||
    !qa.success ||
    design.data.skill_review.content_flags.length ||
    qa.data.issues.some(({ check }) =>
      ['images', 'claims', 'products'].includes(check)
    )
  )
    return []
  const used = new Set(design.data.asset_ids)
  const approved = new Set(approvedClaims.map(normalizeClaim))
  return design.data.skill_review.images.flatMap((image) =>
    used.has(image.asset_id) &&
    image.inspected_at_render_size &&
    (image.asset_id === reviewAssetId ||
      image.promotional_text.every((claim) =>
        approved.has(normalizeClaim(claim))
      ))
      ? [image.asset_id]
      : []
  )
}

function catalogPriority(photo: ProductPhoto) {
  if (photo.kind === 'cutout') return 0
  if (photo.kind === 'packshot') return 1
  return 2
}

export async function reuseProductArtwork(
  db: ClientDesignDb,
  actor: DesignActor,
  job: DesignJob,
  origin: string,
  inventory: ProductInventory,
  input: z.infer<z.ZodObject<typeof productArtworkLookup>> & {
    prior_asset_id?: string
  },
  approvedClaims: readonly string[] = []
) {
  const product = inventory.find(
    ({ product_id }) => product_id === input.product_id
  )
  if (!product) throw new Error('Choose a product ID from this job.')
  if (
    input.variant_id &&
    !product.variants.some(({ id }) => id === input.variant_id)
  )
    throw new Error('Choose a variant ID from this product.')
  const matches = (photo: ProductPhoto) =>
    !input.variant_id || photo.shopify_variant_ids.includes(input.variant_id)
  const matching = product.photos.filter(matches)
  const sources = new Map(matching.map((photo) => [photo.id, photo]))

  const batchSize = 100
  for (let offset = 0; sources.size; offset += batchSize) {
    const query = designDb(db)
      .from('client_design_assets')
      .select(
        'id,job_id,path,role,source_photo_id,client_design_jobs!inner(tenant_id,created_at)'
      )
      .eq('product_id', product.product_id)
      .eq('client_design_jobs.tenant_id', actor.tenant_id)
      .neq('role', 'design')
    if (input.prior_asset_id) query.eq('id', input.prior_asset_id)
    const assets = await query
      .order('client_design_jobs(created_at)', { ascending: false })
      .order('job_id', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + batchSize - 1)
    if (assets.error)
      throw new Error('Earlier product images could not be checked.')
    const page = assets.data ?? []
    if (!page.length) break
    const prior = page.filter(({ source_photo_id }) =>
      sources.has(source_photo_id ?? '')
    )
    if (!prior.length) {
      if (page.length < batchSize) break
      continue
    }
    const withAssets = [...new Set(prior.map(({ job_id }) => job_id))]
    const submissions = await designDb(db)
      .from('client_design_submissions')
      .select(
        'job_id,version,asset_ids:design->asset_ids,skill_review:design->skill_review,qa'
      )
      .in('job_id', withAssets)
      .order('version', { ascending: false })
      .limit(withAssets.length * 9)
    if (submissions.error)
      throw new Error('Earlier image reviews could not be checked.')
    const latest = new Map<string, Set<string>>()
    for (const row of submissions.data ?? []) {
      if (!latest.has(row.job_id))
        latest.set(
          row.job_id,
          new Set(
            inspectedProductAssets(
              { design: row, qa: row.qa },
              approvedClaims,
              input.prior_asset_id
            )
          )
        )
    }
    for (const asset of prior) {
      const photo = sources.get(asset.source_photo_id ?? '')
      if (
        !photo ||
        !latest.get(asset.job_id)?.has(asset.id) ||
        asset.role === 'design' ||
        asset.path !== `${actor.tenant_id}/${asset.job_id}/${asset.id}` ||
        (asset.role !== 'generated' && !canPlaceProductPhoto(photo))
      )
        continue
      const stored = await db.storage
        .from(clientAssetBucket)
        .download(asset.path)
      if (stored.error) {
        if ('status' in stored.error && Number(stored.error.status) === 404)
          continue
        if (
          'statusCode' in stored.error &&
          Number(stored.error.statusCode) === 404
        )
          continue
        throw new Error(
          'A verified draft image could not be opened. Retry before generating.'
        )
      }
      if (!stored.data) continue
      const result =
        asset.job_id === job.id
          ? { asset_id: asset.id, url: clientAssetUrl(origin, asset.id) }
          : await saveClientAsset(db, actor, job, origin, {
              url: clientAssetUrl(origin, asset.id),
              role: asset.role,
              productId: product.product_id,
              sourcePhotoId: photo.id,
              read: async () => new Uint8Array(await stored.data.arrayBuffer())
            })
      return {
        ...result,
        source: 'saved_draft' as const,
        source_photo_id: photo.id,
        ...(input.prior_asset_id && { needs_image_inspection: true })
      }
    }
    if (page.length < batchSize) break
  }
  if (input.prior_asset_id) return null

  const catalog = matching.filter(canPlaceProductPhoto)
  if (product.cutout && matches(product.cutout)) catalog.unshift(product.cutout)
  catalog.sort((a, b) => catalogPriority(a) - catalogPriority(b))
  for (const photo of catalog) {
    try {
      const result = await saveClientAsset(db, actor, job, origin, {
        url: photo === product.cutout ? photo.url.split('?')[0]! : photo.url,
        fetchUrl: photo.url,
        role: 'catalog',
        productId: product.product_id,
        sourcePhotoId: photo.id
      })
      return {
        ...result,
        source: 'catalog' as const,
        source_photo_id: photo.id
      }
    } catch (error) {
      if (!(error instanceof ClientImageUnavailable)) throw error
    }
  }
  return null
}
