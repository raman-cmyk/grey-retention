import 'server-only'
import sharp from 'sharp'
import { readPhotoLibrary } from '@/features/onboarding/photo-library'
import { emailPhotoUrl, photoKey } from '@/features/onboarding/site/photos'
import { readPhotoTags } from '@/features/photo-tags/store'
import type { Store } from '@/features/email-build/ports'
import {
  downloadClientImage,
  hostedClientAsset,
  normalizeClientImage,
  saveClientAsset
} from './assets'
import {
  assetProductSource,
  canPlaceProductPhoto,
  photoId,
  readClientProductPhotos,
  type ProductPhoto
} from './product-photos'
import type { ClientDesignDb, DesignActor, DesignJob } from './store'
import { designVisual } from './visual'

type ProductInventory = Awaited<ReturnType<typeof readClientProductPhotos>>

export const photoSources = [
  'catalog',
  'site',
  'customer',
  'founder',
  'upload',
  'brand_kit'
] as const
type PhotoSource = (typeof photoSources)[number]

type BrandPhoto = {
  photo_id: string
  source: PhotoSource
  kind: string
  label: string | null
  usage: 'email_or_reference' | 'reference_only'
  product_id: string | null
  product_title?: string
  source_photo_id?: string
  shopify_variant_ids?: string[]
  variant_names?: string[]
  has_claims: boolean | null
  visual_label?: ProductPhoto['visual_label']
  url?: string
  storagePath?: string
  /** A scene photo that is still resting (IMG-REPEAT-001). */
  used_emails_ago?: number
}

/** The name a placed photo is saved under. */
export const photoSource = (photo: Pick<BrandPhoto, 'photo_id' | 'url'>) =>
  photo.url ?? 'brand-upload:' + photo.photo_id

/** A photo that can be the background or scene of an email. */
export const isScenePhoto = (photo: BrandPhoto) =>
  photo.usage === 'email_or_reference' &&
  !photo.product_id &&
  photo.kind !== 'logo' &&
  photo.source !== 'founder'

export const cutoutBrowseId = (productId: string, sourcePhotoId: string) =>
  photoId(productId, 'cutout:' + sourcePhotoId)

function photoMetadata(photo: BrandPhoto) {
  const metadata = { ...photo }
  delete metadata.url
  delete metadata.storagePath
  return metadata
}

export function catalogPhotoEntries(
  inventory: ProductInventory,
  products: Store['products'],
  selected: ReadonlySet<string>
) {
  const titles = new Map(products.map(({ id, title }) => [id, title]))
  return inventory.flatMap(({ product_id, photos, cutout, variants }) =>
    [...photos, ...(cutout ? [cutout] : [])].map((photo): BrandPhoto => {
      const product_title = titles.get(product_id)
      return {
        photo_id:
          photo === cutout ? cutoutBrowseId(product_id, photo.id) : photo.id,
        source: 'catalog',
        kind: photo.kind,
        label: photo.visual_label?.description ?? product_title ?? null,
        usage:
          selected.has(product_id) && canPlaceProductPhoto(photo)
            ? 'email_or_reference'
            : 'reference_only',
        product_id,
        product_title,
        source_photo_id: photo.id,
        shopify_variant_ids: photo.shopify_variant_ids,
        variant_names: variants
          .filter(
            ({ id, title }) =>
              photo.shopify_variant_ids.includes(id) &&
              title !== 'Default Title'
          )
          .map(({ title }) => title),
        has_claims: photo.has_claims,
        visual_label: photo.visual_label,
        url: photo.url
      }
    })
  )
}

function externalPhoto(
  tenantId: string,
  source: PhotoSource,
  kind: string,
  url: string,
  label: string | null,
  canPlace: boolean,
  has_claims: boolean | null = null
): BrandPhoto {
  return {
    photo_id: photoId(tenantId, source + ':' + url),
    source,
    kind,
    label,
    url,
    has_claims,
    product_id: null,
    usage: canPlace ? 'email_or_reference' : 'reference_only'
  }
}

export async function readBrandPhotos(
  db: ClientDesignDb,
  tenantId: string,
  store: Store,
  selected: ProductInventory,
  productId?: string,
  /**
   * A flow email: words on a label are no reason to keep a photo of the
   * product in use out of it (FLOW-OFFER-001). A banner stays a reference.
   */
  labelsAllowed = false
) {
  const selectedIds = new Set(selected.map(({ product_id }) => product_id))
  const products = store.products.filter(
    ({ id, featurable, image }) =>
      featurable && image && (!productId || productId === id)
  )
  const other = products.filter(({ id }) => !selectedIds.has(id))
  const batches: Store['products'][] = []
  for (let offset = 0; offset < other.length; offset += 25)
    batches.push(other.slice(offset, offset + 25))
  const [moreCatalog, library, tags, uploads] = await Promise.all([
    Promise.allSettled(
      batches.map((batch) => readClientProductPhotos(db, tenantId, batch))
    ),
    productId ? [] : readPhotoLibrary(db, tenantId).catch(() => null),
    productId ? [] : readPhotoTags(db, tenantId).catch(() => null),
    productId
      ? { data: [], error: null }
      : db
          .from('assets')
          .select(
            'id,category,filename,storage_path,product_id,media_type,classification_source'
          )
          .eq('tenant_id', tenantId)
          .eq('synthetic', false)
          .order('created_at', { ascending: false })
          .order('id')
          .limit(500)
  ])
  const checkedPhotos = new Map((tags ?? []).map((tag) => [tag.url, tag]))
  const catalog = [
    ...selected,
    ...moreCatalog.flatMap((batch) =>
      batch.status === 'fulfilled' ? batch.value : []
    )
  ].filter((entry) => !productId || productId === entry.product_id)
  const photos = catalogPhotoEntries(catalog, products, selectedIds)
  if (!productId) {
    const confirmed = store.confirmed
    const knownUrls = new Set(
      photos.flatMap(({ url }) => (url ? [photoKey(url)] : []))
    )
    const add = (photo: BrandPhoto) => {
      if (!photo.url || !emailPhotoUrl(photo.url)) return
      const key = photoKey(photo.url)
      if (knownUrls.has(key)) return
      knownUrls.add(key)
      photos.push(photo)
    }
    if (confirmed?.founder?.photo) {
      const { image, alt } = confirmed.founder.photo
      add(externalPhoto(tenantId, 'founder', 'portrait', image, alt, true))
    }
    for (const { image, alt } of confirmed?.customerPhotos ?? [])
      add(externalPhoto(tenantId, 'customer', 'customer', image, alt, true))
    for (const photo of library ?? []) {
      if (photo.source !== 'site') continue
      const tag = checkedPhotos.get(photo.url)
      if (tag?.catalog_label?.blank) continue
      const checkedClean =
        tag?.state === 'tagged' &&
        (tag.text_amount === 'none' ||
          (labelsAllowed && tag.text_amount !== 'large')) &&
        ['lifestyle', 'detail', 'texture', 'model'].includes(tag.kind ?? '')
      const hasClaims =
        tag?.state === 'tagged' ? tag.text_amount !== 'none' : null
      const ready =
        photo.kind === 'lifestyle' &&
        (checkedClean ||
          (hasClaims !== true &&
            confirmed?.lifestylePhoto?.image === photo.url))
      add(
        externalPhoto(
          tenantId,
          'site',
          tag?.kind ?? photo.kind,
          photo.url,
          tag?.about ?? photo.alt,
          ready,
          hasClaims
        )
      )
    }
    for (const [label, url] of [
      ['Logo for light surfaces', store.brand.logo],
      ['Logo for dark surfaces', store.brand.logoOnDark]
    ] as const) {
      if (url && URL.canParse(url) && new URL(url).protocol === 'https:')
        photos.push(
          externalPhoto(tenantId, 'brand_kit', 'logo', url, label, true)
        )
    }
    for (const row of uploads.data ?? []) {
      if (
        row.category === 'unusable' ||
        !row.storage_path.startsWith(tenantId + '/') ||
        !/^image\/(?:jpeg|png|webp|gif)$/.test(row.media_type)
      )
        continue
      // Uploaded portraits and artwork are available as references. An
      // owner-labeled brand logo or lifestyle photo may be placed.
      const ready =
        row.classification_source === 'owner' &&
        !row.product_id &&
        (row.category === 'logo' || row.category === 'lifestyle')
      photos.push({
        photo_id: photoId(tenantId, 'upload:' + row.id),
        source: 'upload',
        kind: row.category ?? 'unclassified',
        label: row.filename,
        product_id: row.product_id,
        has_claims: null,
        usage: ready ? 'email_or_reference' : 'reference_only',
        storagePath: row.storage_path
      })
    }
  }
  return {
    photos,
    unavailable_sources: [
      ...(moreCatalog.some((batch) => batch.status === 'rejected')
        ? ['catalog']
        : []),
      ...(!library ? ['site'] : []),
      ...(!tags ? ['site_photo_checks'] : []),
      ...(uploads.error ? ['upload'] : [])
    ]
  }
}

export function brandPhotoPage(
  photos: BrandPhoto[],
  filter: { source?: PhotoSource; kind?: string; offset: number }
) {
  const matching = photos.filter(
    (photo) =>
      (!filter.source || photo.source === filter.source) &&
      (!filter.kind || photo.kind === filter.kind)
  )
  // Rested photos first, then those used longest ago.
  const ordered = matching.sort(
    (a, b) =>
      a.usage.localeCompare(b.usage) ||
      (b.used_emails_ago ?? Infinity) - (a.used_emails_ago ?? Infinity) ||
      0
  )
  const end = filter.offset + 25
  return {
    photos: ordered.slice(filter.offset, end).map(photoMetadata),
    total: matching.length,
    next_offset: end < matching.length ? end : null,
    sources: photoSources.flatMap((source) => {
      const entries = photos.filter((photo) => photo.source === source)
      return entries.length
        ? [
            {
              source,
              count: entries.length,
              kinds: [...new Set(entries.map(({ kind }) => kind))]
            }
          ]
        : []
    })
  }
}

export async function openBrandPhoto(
  db: ClientDesignDb,
  actor: DesignActor,
  job: DesignJob,
  origin: string,
  inventory: ProductInventory,
  photo: BrandPhoto,
  useInEmail: boolean
) {
  const uploadPath = photo.storagePath
  const read = async () => {
    if (!uploadPath && photo.url) return downloadClientImage(photo.url)
    if (!uploadPath?.startsWith(actor.tenant_id + '/'))
      throw new Error('This photo is unavailable in the workspace.')
    const image = await db.storage.from('brand-assets').download(uploadPath)
    if (image.error || !image.data)
      throw new Error('The uploaded brand photo could not be opened.')
    return new Uint8Array(await image.data.arrayBuffer())
  }
  const metadata = photoMetadata(photo)
  const sourceUrl = photoSource(photo)
  if (useInEmail && photo.usage === 'email_or_reference') {
    const provenance = photo.product_id
      ? assetProductSource(inventory, {
          image_url: sourceUrl,
          product_id: photo.product_id,
          source_photo_id: photo.source_photo_id,
          role: 'catalog'
        })
      : undefined
    const saved = await saveClientAsset(db, actor, job, origin, {
      url: provenance?.sourceUrl ?? sourceUrl,
      role: provenance ? 'catalog' : 'lifestyle',
      productId: provenance?.productId,
      sourcePhotoId: provenance?.sourcePhotoId,
      read
    })
    const asset = await hostedClientAsset(db, saved.asset_id, job.id)
    if (!asset)
      throw new Error('The registered brand photo could not be opened.')
    return designVisual(
      new Uint8Array(await asset.arrayBuffer()),
      {
        ...metadata,
        ...saved
      },
      1000,
      'photo'
    )
  }
  const normalized = await normalizeClientImage(await read())
  const image = sharp(normalized.data)
  const stats = await image.stats()
  if (
    stats.channels.every(({ min, max }) => max - min <= 2) ||
    stats.channels[3]?.max === 0
  )
    throw new Error(
      'This photo is blank. Choose another image from the library.'
    )
  const data = await image
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 94 })
    .toBuffer()
  const storage = db.storage.from('reference-campaigns')
  const path =
    actor.tenant_id +
    '/' +
    job.campaign_id +
    '/claude-brand-' +
    photo.photo_id +
    '.jpg'
  const upload = await storage.upload(path, data, {
    contentType: 'image/jpeg',
    upsert: true
  })
  if (upload.error) throw new Error('The photo preview could not be saved.')
  const signed = await storage.createSignedUrl(path, 7200)
  if (signed.error || !signed.data?.signedUrl)
    throw new Error('The photo preview could not be opened.')
  return designVisual(
    data,
    {
      ...metadata,
      preview_url: signed.data.signedUrl,
      ...(useInEmail
        ? {
            usage_note:
              'Use this image as a reference. It cannot be placed directly in this email.'
          }
        : {})
    },
    1000,
    'photo'
  )
}
