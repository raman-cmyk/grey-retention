// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import sharp from 'sharp'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  ai: vi.fn(),
  sees: vi.fn(() => true),
  fetch: vi.fn(),
  original: vi.fn(),
  tags: vi.fn()
}))
vi.mock('@/features/ai/budget-ledger', () => ({
  SupabaseBudgetLedger: class {}
}))
vi.mock('@/features/ai/run', () => ({ runAi: m.ai }))
vi.mock('@/features/ai/setup', () => ({ aiTakesPictures: m.sees }))
vi.mock('@/features/inbox/image-fetch', () => ({
  createImageFetcher: () => ({ fetch: m.fetch })
}))
vi.mock('@/features/campaign-workspace/reference-layout', () => ({
  readReferenceOriginal: m.original
}))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => ({}) }))
vi.mock('@/features/photo-tags/store', () => ({ readPhotoTags: m.tags }))
vi.mock('@/features/cutouts/store', () => ({
  readEmailCutouts: async () => []
}))
const product = {
  id: 'balm',
  title: 'Balm',
  image: 'https://shop.example/balm.jpg',
  url: 'https://shop.example/products/balm',
  featurable: true
}
vi.mock('@/features/onboarding/store-source', () => ({
  ownStoreSource: () => ({
    read: async () => ({ brand: { name: 'Cedar & Co' }, products: [product] })
  })
}))
import { campaignPictures } from './campaign-pictures'
import { referencePictures } from './own-reference'
import { proposePictureSwap } from './picture-swap'

const person = 'https://shop.example/person.jpg'
const theirs = 'https://other.example/holding.jpg'
const inEmail = campaignPictures(
  `<a href="${product.url}?utm_source=x"><img src="https://shop.example/top.jpg" alt="Top"></a><h2>A resolution</h2><img src="https://shop.example/last.jpg" alt="Hand with jar">`
)
const run = () =>
  proposePictureSwap({} as never, {} as never, {
    tenant: '00000000-0000-4000-8000-000000000001',
    campaign: '00000000-0000-4000-8000-000000000002',
    reference: '00000000-0000-4000-8000-000000000003',
    instruction: 'i dont like the last imag, there is a person hplioding a jar',
    history: [],
    inEmail
  })
type Listed = { number: number; role: string; from?: string }
const listed = () =>
  JSON.parse(m.ai.mock.calls[0]![0].request.user).pictures as Listed[]
/** Answers with the number the model was really given. */
const pick = (use: (list: Listed[]) => number, picture = 2) =>
  m.ai.mockImplementation(async ({ request }) => ({
    ok: true,
    content: {
      reply: 'The last picture becomes a person holding the jar.',
      swaps: [
        {
          picture,
          use: use(JSON.parse(request.user.split('\n')[0]).pictures),
          alt: 'A person holding the jar'
        }
      ]
    }
  }))
beforeEach(async () => {
  vi.clearAllMocks()
  m.sees.mockReturnValue(true)
  const bytes = await sharp({
    create: { width: 40, height: 40, channels: 3, background: '#aa8866' }
  })
    .jpeg()
    .toBuffer()
  m.fetch.mockResolvedValue({ ok: true, bytes })
  m.original.mockResolvedValue({
    brand: 'Another Brand',
    html: `<img src="${theirs}" alt="Person holding a jar">`
  })
  m.tags.mockResolvedValue([
    {
      url: person,
      product_id: null,
      position: 0,
      state: 'tagged',
      kind: 'model',
      text_amount: 'none',
      people: true,
      about: 'A woman holding the jar'
    }
  ])
})

describe('another picture asked for in the chat (CAMP-PICTURE-001)', () => {
  it('replaces the last picture with a store photo of a person', async () => {
    pick((list) => list.find(({ role }) => role === 'choice')!.number)
    expect(await run()).toEqual({
      reply: 'The last picture becomes a person holding the jar.',
      pictures: [{ position: 1, to: person, alt: 'A person holding the jar' }]
    })
    expect(listed().map(({ role }) => role)).toEqual([
      'in_email',
      'in_email',
      'choice',
      'choice',
      'example'
    ])
    // One numbered sheet per role.
    expect(m.ai.mock.calls[0]![0].request.images).toHaveLength(3)
  })
  it('never uses a picture of another brand', async () => {
    pick((list) => list.find(({ role }) => role === 'example')!.number)
    expect(await run()).toEqual({ failed: 'unavailable' })
  })
  it('may use a picture of the store’s own earlier email', async () => {
    m.original.mockResolvedValue({
      brand: 'CEDAR & CO',
      html: `<img src="${theirs}" alt="Person holding a jar">`
    })
    pick((list) => list.find(({ from }) => from?.includes('own'))!.number)
    expect(await run()).toMatchObject({ pictures: [{ to: theirs }] })
    expect(await referencePictures('t', 'r', undefined)).toMatchObject({
      own: false
    })
  })
  it('keeps a product photo with its own product link, and says why', async () => {
    const main = (list: Listed[]) =>
      list.filter(({ role }) => role === 'choice')[1]!.number
    pick(main)
    const refused = await run()
    expect(refused).toMatchObject({ pictures: [] })
    expect(refused).toHaveProperty('reply', expect.stringContaining('Balm'))
    pick(main, 1)
    expect(await run()).toMatchObject({
      pictures: [{ position: 0, to: product.image }]
    })
  })
  it('passes on what is missing when no photo fits', async () => {
    const reply = 'Your photos have no person holding the jar.'
    m.ai.mockResolvedValue({ ok: true, content: { reply, swaps: [] } })
    expect(await run()).toEqual({ reply, pictures: [] })
  })
  it('works from descriptions when the provider takes no pictures', async () => {
    m.sees.mockReturnValue(false)
    pick((list) => list.find(({ role }) => role === 'choice')!.number)
    expect(await run()).toMatchObject({ pictures: [{ to: person }] })
    expect(m.fetch).not.toHaveBeenCalled()
    expect(m.ai.mock.calls[0]![0].request).not.toHaveProperty('images')
  })
  it('says apart that the credits ran out', async () => {
    m.ai.mockResolvedValue({ ok: false, code: 'cap_reached' })
    expect(await run()).toEqual({ failed: 'cap_reached' })
  })
})
