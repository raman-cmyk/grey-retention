import 'server-only'
import sharp, { type OverlayOptions } from 'sharp'
import { readReferenceOriginal } from '@/features/campaign-workspace/reference-layout'
import { setupReference } from '@/features/campaign-workspace/setup-reference'
import { ownStoreSource } from '@/features/onboarding/store-source'
import { readPhotoTags } from '@/features/photo-tags/store'
import { cropSafe } from '@/features/photo-tags/tags'
import { SupabaseMemoryStore } from '@/features/agents/supabase-stores'
import type { CloneTenantConfig } from '@/features/figma-design/clone-v2'
import { offersAt, endOfLocalDay } from '@/features/email-build/ports'
import { SupabaseOfferSource } from '@/features/offers/source'
import { createImageFetcher } from '@/features/inbox/image-fetch'
import type { ReferenceCampaign } from '../campaign-contract'
import type { CampaignDb } from '../campaign-store'
import type { AiImage } from '@/lib/providers/contracts'
import { captureV9Html } from './browser'
import { checkV9Inputs, type V9Brand, type V9Task } from './preflight'
import type { V9Reference } from './run'
import { V9CampaignStorage } from './campaign-storage'
import { v9ImageFixture } from './fixture'
import { captureV9Image } from './raster'

const fetcher = createImageFetcher({
  accept: 'image/jpeg,image/png,image/webp,image/gif',
  protocols: ['https:'],
  ports: ['443']
})

export async function v9ImageBytes(url: string) {
  const result = await fetcher.fetch(url, {
    maxBytes: 12000000,
    timeoutMs: 9000
  })
  if (!result.ok) throw new Error('A required brand image could not be read.')
  return Buffer.from(result.bytes)
}

/** Keep every tagged photo represented within the adapter's visual envelope. */
async function photoSheets(
  photos: readonly { url: string }[]
): Promise<AiImage[]> {
  const columns = 5,
    width = 196,
    height = 170
  // Leave room in the shared AI adapter for the reference and the render.
  const perSheet = Math.max(25, Math.ceil(photos.length / 6))
  const result: AiImage[] = []
  for (let start = 0; start < photos.length; start += perSheet) {
    const sheet = photos.slice(start, start + perSheet)
    const composite: OverlayOptions[] = []
    for (let row = 0; row < sheet.length; row += columns) {
      await Promise.all(
        sheet.slice(row, row + columns).map(async (photo, column) => {
          const index = start + row + column + 1
          const data = await v9ImageBytes(photo.url)
          const thumbnail = await sharp(data, { limitInputPixels: 60000000 })
            .autoOrient()
            .resize(width - 8, height - 24, {
              fit: 'contain',
              background: '#ffffff'
            })
            .flatten({ background: '#ffffff' })
            .png()
            .toBuffer()
          const left = column * width
          const top = Math.floor(row / columns) * height
          composite.push({ input: thumbnail, left: left + 4, top: top + 4 })
          const label = Buffer.from(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20"><text x="6" y="15" font-size="13" fill="#111">Photo ${index}</text></svg>`
          )
          composite.push({ input: label, left, top: top + height - 20 })
        })
      )
    }
    const buffer = await sharp({
      create: {
        width: width * columns,
        height: Math.ceil(sheet.length / columns) * height,
        channels: 3,
        background: '#ffffff'
      }
    })
      .composite(composite)
      .jpeg({ quality: 86 })
      .toBuffer()
    result.push(await visionImage(buffer))
  }
  return result
}

export type V9PreparedCampaign = {
  reference: V9Reference
  source: string
  brand: V9Brand
  task: V9Task
  brandStyle: Awaited<
    ReturnType<ReturnType<typeof ownStoreSource>['read']>
  >['brand']
  facts: Awaited<ReturnType<ReturnType<typeof ownStoreSource>['read']>>['facts']
  maxDiscount: number
  offers: Awaited<ReturnType<typeof offersAt>>
  at: string
}

const visionImage = async (raw: Buffer): Promise<AiImage> => ({
  mediaType: 'image/jpeg',
  base64: (
    await sharp(raw, { limitInputPixels: 60000000 })
      .flatten({ background: '#ffffff' })
      .resize({
        width: 1400,
        height: 7400,
        fit: 'inside',
        withoutEnlargement: true
      })
      .jpeg({ quality: 85 })
      .toBuffer()
  ).toString('base64')
})
export { visionImage }

export async function prepareV9Campaign(
  db: CampaignDb,
  row: ReferenceCampaign,
  config: CloneTenantConfig['referenceV9']
): Promise<V9PreparedCampaign> {
  const setup = setupReference(row.checkpoint)
  if (!setup?.brief.trim() || !setup.products.length)
    throw new Error(
      'Open Campaigns → Steal a design and save a campaign brief and featured products before running v9.'
    )
  const [store, book, tagged, original] = await Promise.all([
    ownStoreSource(db).read(row.tenant_id),
    new SupabaseMemoryStore(db).brandBook(row.tenant_id),
    readPhotoTags(db, row.tenant_id),
    row.checkpoint.v9Image === true
      ? Promise.resolve(null)
      : readReferenceOriginal(db, row.tenant_id, row.reference_id)
  ])
  const fixture =
    row.checkpoint.v9Image === true
      ? v9ImageFixture.parse(
          await new V9CampaignStorage(db, row).read('fixture.json')
        )
      : null
  if (store.sample || (!original && !fixture))
    throw new Error('The live brand or reference is unavailable for v9.')
  const { brand: identity } = store
  if (!store.fonts?.length)
    throw new Error(
      'Brand fonts missing. Save font files for the brand before running v9.'
    )
  if (!identity.logo || !identity.logoOnDark)
    throw new Error(
      'Save brand logos for light and dark backgrounds before running v9.'
    )
  const selected = new Set(setup.products.map((p) => p.id))
  const available = store.products.filter(
    (p) => p.featurable && p.image && p.url
  )
  const products = available
    .filter((p) => selected.has(p.id))
    .map((p) => ({
      ...p,
      name: p.title,
      photos: [p.image],
      label_text: config?.productLabels[p.id] ?? []
    }))
  if (products.length !== selected.size)
    throw new Error('A featured product has left the live catalog.')
  const unconfirmed = products
    .filter((p) => !p.label_text.length)
    .map((p) => p.title)
  if (unconfirmed.length)
    throw new Error(
      `Confirm the exact product label text before v9 can run: ${unconfirmed.join(', ')}.`
    )
  const photos = tagged
    .filter(
      (photo) =>
        photo.state === 'tagged' && photo.kind && photo.width && photo.height
    )
    .map((photo) => ({
      id: photo.id,
      url: photo.url,
      kind: photo.kind!,
      text: photo.text_amount ?? 'unknown',
      people: photo.people ? 'present' : 'none',
      background: photo.plain_background ? 'plain' : 'busy',
      crop: cropSafe(photo) ? ('any' as const) : ('whole' as const),
      aspect: photo.width! / photo.height!,
      product_id: photo.product_id,
      about: photo.about
    }))
  if (!photos.length)
    throw new Error('Save tagged brand photos before running v9.')
  const at =
    endOfLocalDay(setup.date, store.timezone) ?? new Date().toISOString()
  const current = await offersAt(new SupabaseOfferSource(db), row.tenant_id, at)
  const approved = setup.offer?.code
  const codes = current.codes.filter(
    (c) => approved === c.code && c.percent <= current.maxDiscountPercent
  )
  if (approved && !codes.length)
    throw new Error(
      'The selected discount is no longer approved for this campaign.'
    )
  const offers = {
    ...current,
    maxDiscountPercent: codes[0]?.percent ?? 0,
    codes
  }
  const captured = fixture
    ? await captureV9Image(
        Buffer.from(fixture.base64, 'base64'),
        fixture.canvasWidth,
        async () => fixture.words
      )
    : await captureV9Html(original!.html)
  const reference = {
    ...captured.reference,
    images: [await visionImage(captured.bytes)]
  }
  const brand: V9Brand = {
    evidence: {
      brand: identity,
      brand_book: book?.content ?? {},
      fonts: store.fonts.flatMap((font) =>
        font.roles.map((role) => ({
          role,
          value: font.family,
          files: font.faces
        }))
      ),
      palette: ['ink', 'dark', 'accent', 'background'].map((role) => ({
        role,
        hex: identity[role as 'ink' | 'dark' | 'accent' | 'background']
      })),
      logos: {
        light_background: identity.logo,
        dark_background: identity.logoOnDark
      },
      products,
      catalog: available.map(({ id, title, price, url, image }) => ({
        id,
        title,
        price,
        url,
        image
      })),
      photos: photos.map((photo, index) => ({
        ...photo,
        visual_number: index + 1
      })),
      photo_visual_guide:
        'Each photo is shown on a contact sheet labelled with its visual number. The inventory contains its exact original URL.',
      pages: [identity.site, ...(config?.verifiedPages ?? [])],
      approved_offers: offers.codes,
      max_discount: offers.maxDiscountPercent,
      colour_rules: [],
      facts: store.facts,
      confirmed: store.confirmed,
      owner_examples: store.ownerExamples,
      owner_preferences: store.design,
      fonts_by_role: store.fonts,
      tokens: store.tokens
    },
    images: []
  }
  const task: V9Task = {
    brief: setup.brief,
    featured_products: setup.products.map(({ id }) => id),
    colour_mode: config?.colourMode ?? 'brand',
    canvas_width_px: reference.canvas_width_px
  }
  checkV9Inputs(reference, brand, task)
  brand.images = await photoSheets(photos)
  return {
    reference,
    source: captured.bytes.toString('base64'),
    brand,
    task,
    brandStyle: identity,
    facts: store.facts,
    maxDiscount: offers.maxDiscountPercent,
    offers,
    at
  }
}
