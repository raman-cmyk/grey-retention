import 'server-only'
import { z } from 'zod'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { chatAi, claudeChatEnv } from '@/features/ai/chat'
import { aiTakesPictures } from '@/features/ai/setup'
import { ownStoreSource } from '@/features/onboarding/store-source'
import { importable } from '@/features/klaviyo-push/html'
import type { AiImage } from '@/lib/providers/contracts'
import type { createServiceClient } from '@/lib/supabase/service'
import {
  campaignPictureEditSchema,
  type CampaignPictureEdit
} from './campaign-contract'
import type { CampaignPicture } from './campaign-pictures'
import type { CampaignDb } from './campaign-store'
import {
  pictureSwapInstructions,
  pictureSwapOutput,
  pictureSwapPromptVersion
} from './copy-prompt'
import { sheetPhotos } from './designer/sheet'
import { referencePictures } from './own-reference'
import { brandPhotoAssets } from './photo-assets'
import {
  isTall,
  loadPicture,
  picturesPerSheet,
  pictureSheet,
  tallParts,
  type LoadedPicture
} from './picture-sheet'

const maxInEmail = 24
const maxOwnEarlier = 9
const maxExamples = 12

const page = (url: string | null) => url?.split(/[?#]/)[0] ?? null

const answerSchema = z.object({
  reply: z.string().trim().min(1),
  swaps: z.array(z.unknown()).catch([])
})
const swapSchema = z.object({
  picture: z.number().int(),
  use: z.number().int(),
  alt: z.string()
})

type Numbered = {
  number: number
  url: string
  facts: Record<string, unknown>
} & (
  | { role: 'in_email'; picture: CampaignPicture }
  | { role: 'choice'; product: { title: string; url: string } | null }
  | { role: 'example' }
)
type SwapAnswer = { reply: string; pictures: CampaignPictureEdit[] }

/** The model's numbers turned into photos GROS itself offered. */
export function readSwaps(
  content: unknown,
  list: readonly Numbered[]
): SwapAnswer | null {
  const answer = answerSchema.safeParse(content).data
  if (!answer) return null
  const byNumber = new Map(list.map((item) => [item.number, item]))
  const pictures = new Map<number, CampaignPictureEdit>()
  let elsewhere: string | null = null
  for (const raw of answer.swaps.slice(0, 6)) {
    const swap = swapSchema.safeParse(raw).data
    const old = swap && byNumber.get(swap.picture)
    const chosen = swap && byNumber.get(swap.use)
    if (
      !swap ||
      old?.role !== 'in_email' ||
      chosen?.role !== 'choice' ||
      chosen.url === old.url
    )
      continue
    // A product's main photo must lead to that product (link-issues.ts).
    if (chosen.product && page(old.picture.link) !== page(chosen.product.url)) {
      elsewhere = chosen.product.title
      continue
    }
    const edit = campaignPictureEditSchema.safeParse({
      position: old.picture.position,
      to: chosen.url,
      alt: swap.alt.replace(/\s+/g, ' ').trim().slice(0, 160)
    }).data
    if (edit) pictures.set(edit.position, edit)
  }
  if (pictures.size)
    return {
      reply: answer.reply.slice(0, 600).trim(),
      pictures: [...pictures.values()]
    }
  if (elsewhere)
    return {
      reply: `The photo that fits best shows ${elsewhere.slice(0, 160)}, but this picture does not lead to that product. GROS keeps a product photo and its link together, so I left the picture as it is. Tell me if another photo is fine.`,
      pictures: []
    }
  // It named a swap that cannot be made: its words would promise a change.
  if (answer.swaps.length) return null
  return { reply: answer.reply.slice(0, 600).trim(), pictures: [] }
}

/**
 * CAMP-PICTURE-001: the owner asks for another picture in the finished email.
 * GROS looks at the email's pictures, the store's own photos and the email
 * beside it, and proposes the swap. It makes no new picture and saves nothing.
 */
export async function proposePictureSwap(
  db: CampaignDb,
  service: NonNullable<ReturnType<typeof createServiceClient>>,
  input: {
    tenant: string
    campaign: string
    reference: string
    instruction: string
    history: readonly { role: string; text: string }[]
    inEmail: readonly CampaignPicture[]
  }
): Promise<SwapAnswer | { failed: 'cap_reached' | 'unavailable' }> {
  if (!input.inEmail.length)
    return {
      reply: 'This email has no picture that can be replaced.',
      pictures: []
    }
  const store = await ownStoreSource(db).read(input.tenant, { keep: 'all' })
  const products = store.products.filter((p) => p.featurable)
  const [brand, reference] = await Promise.all([
    brandPhotoAssets(db, input.tenant, products),
    referencePictures(input.tenant, input.reference, store.brand.name)
  ])
  // Photos of the products this email is about come first.
  const links = new Set(input.inEmail.map(({ link }) => page(link)))
  const shown = new Set(
    products.filter((p) => links.has(page(p.url))).map((p) => p.id)
  )
  const library = brand.photos
    .filter((p) => p.text !== 'large' && importable(p.url))
    .sort(
      (a, b) =>
        Number(!shown.has(a.product?.id ?? '')) -
        Number(!shown.has(b.product?.id ?? ''))
    )
  const byId = new Map(library.map((photo) => [photo.id, photo]))
  const mainPhotos = new Map(products.map((p) => [p.image, p]))
  const sees = !!claudeChatEnv() || aiTakesPictures('copy')

  const wanted = [
    ...input.inEmail.slice(-maxInEmail).map((picture) => ({
      role: 'in_email' as const,
      url: picture.src,
      picture,
      facts: { alt: picture.alt, above: picture.above, below: picture.below }
    })),
    ...(reference.own ? reference.pictures.slice(0, maxOwnEarlier) : []).map(
      ({ src, alt, above, below }) => ({
        role: 'choice' as const,
        url: src,
        product: mainPhotos.get(src) ?? null,
        facts: { from: 'reference email, the store’s own', alt, above, below }
      })
    ),
    ...sheetPhotos(library).map(({ id, url }) => {
      const photo = byId.get(id)!
      return {
        role: 'choice' as const,
        url,
        product: mainPhotos.get(url) ?? null,
        facts: {
          from: 'store photo',
          kind: photo.kind,
          about: photo.about,
          people: photo.people,
          product: photo.product?.title ?? null,
          words_on_it: photo.text
        }
      }
    }),
    ...(reference.own ? [] : reference.pictures.slice(0, maxExamples)).map(
      ({ src, alt, above, below }) => ({
        role: 'example' as const,
        url: src,
        facts: { alt, above, below }
      })
    )
  ]
  const loaded: (LoadedPicture | null)[] = sees
    ? await Promise.all(wanted.map(({ url }) => loadPicture(url)))
    : wanted.map(() => null)
  const tall: LoadedPicture[] = []
  const list: Numbered[] = []
  const seen: { item: Numbered; picture: LoadedPicture }[] = []
  wanted.forEach((entry, i) => {
    const picture = loaded[i] ?? null
    // A photo that does not open cannot be offered.
    if (sees && !picture && entry.role !== 'in_email') return
    // One picture of a whole email shows what he means; it is no photo.
    if (picture && isTall(picture) && entry.role !== 'in_email') {
      if (entry.facts && 'above' in entry.facts) tall.push(picture)
      return
    }
    const item: Numbered = { ...entry, number: list.length + 1 }
    list.push(item)
    if (picture) seen.push({ item, picture })
  })
  const images: AiImage[] = []
  for (const role of ['in_email', 'choice', 'example'] as const) {
    const group = seen.filter(({ item }) => item.role === role)
    for (let i = 0; i < group.length; i += picturesPerSheet)
      images.push(
        await pictureSheet(
          group
            .slice(i, i + picturesPerSheet)
            .map(({ item, picture }) => ({ number: item.number, picture }))
        )
      )
  }
  for (const picture of tall.slice(0, 1))
    images.push(...(await tallParts(picture)))

  const result = await chatAi(
    {
      tenantId: input.tenant,
      purpose: 'copy',
      callerKey: `reference-draft-revision:${input.campaign}`,
      budgetGroup: { kind: 'reference-email', id: input.campaign },
      request: {
        prompt: {
          key: 'reference-picture-swap',
          version: pictureSwapPromptVersion
        },
        system: pictureSwapInstructions,
        user: JSON.stringify({
          instruction: input.instruction,
          history: input.history,
          pictures: list.map(({ number, role, facts }) => ({
            number,
            role,
            ...facts
          }))
        }),
        ...(images.length ? { images: images.slice(0, 8) } : {}),
        maxOutputTokens: 8000,
        temperature: 0.2,
        reasoningEffort: 'medium',
        responseKind: 'json',
        schema: pictureSwapOutput
      }
    },
    {
      ledger: new SupabaseBudgetLedger(service),
      timeoutMs: 80_000,
      check: (content) =>
        readSwaps(content, list)
          ? null
          : 'a swap named a picture or photo that is not in the list with that role'
    }
  )
  if (!result.ok)
    return {
      failed: result.code === 'cap_reached' ? 'cap_reached' : 'unavailable'
    }
  return readSwaps(result.content, list) ?? { failed: 'unavailable' }
}
