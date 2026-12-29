// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const offers = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock('@/features/offers/source', () => ({
  SupabaseOfferSource: class {
    offers = offers.read
  }
}))
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { designChatContext } from './design-chat-context'

const tenant = '00000000-0000-4000-8000-000000000001'
function db(
  profile: unknown,
  error: unknown = null,
  rules: { data: unknown; error: unknown } = { data: [], error: null }
) {
  const query = {
    select: () => query,
    eq: () => query,
    order: () => query,
    limit: async () => rules,
    maybeSingle: async () => ({ data: profile, error })
  }
  return { from: () => query } as unknown as SupabaseClient<Database>
}
const brief = {
  version: 1,
  objective: 'repeat_purchase',
  customer_moment: 'Running low on balm',
  why_now: 'Winter skin needs it',
  reader_takeaway: 'Restock before it runs out',
  cta: { label: 'Restock', url: 'https://example.com' },
  proof_ids: [],
  reference_patterns: [],
  visual_plan: [],
  audience: 'Repeat buyers',
  angle: 'Winter restock reminder for loyal customers',
  lead_product_id: '00000000-0000-4000-8000-000000000002',
  lead_product_title: 'Whipped tallow balm',
  offer_code: 'RESTOCK10',
  proof: [{ id: 'p1', text: 'Rated 4.9 by 800 buyers', kind: 'catalog' }],
  patterns: []
}

describe('design conversation context', () => {
  it('gives the chat the brand voice, approved offers and saved direction', async () => {
    offers.read.mockResolvedValueOnce({
      maxDiscountPercent: 15,
      codes: [{ code: 'RESTOCK10', percent: 10, expiresAt: null }]
    })
    const context = await designChatContext(
      db({
        brand_name: 'Cedar & Co',
        positioning: 'Small-batch skincare',
        voice: 'Warm, plain and honest',
        prohibitions: 'Never say miracle'
      }),
      tenant,
      {
        send_at: '2026-12-24T09:00:00Z',
        draft: {
          subject: 'S',
          preview: 'P',
          html: '<p>x</p>',
          links: [],
          editorial_brief: brief as never
        }
      }
    )
    expect(offers.read).toHaveBeenCalledWith(tenant, '2026-12-24T09:00:00Z')
    expect(context).toEqual({
      brand: {
        name: 'Cedar & Co',
        positioning: 'Small-batch skincare',
        voice: 'Warm, plain and honest',
        avoid: 'Never say miracle'
      },
      offers: {
        maxDiscountPercent: 15,
        codes: [{ code: 'RESTOCK10', percent: 10 }]
      },
      direction: {
        objective: 'repeat_purchase',
        angle: 'Winter restock reminder for loyal customers',
        audience: 'Repeat buyers',
        leadProduct: 'Whipped tallow balm',
        offerCode: 'RESTOCK10',
        readerTakeaway: 'Restock before it runs out',
        proof: ['Rated 4.9 by 800 buyers']
      }
    })
  })

  it('leaves out parts it could not read instead of failing the reply', async () => {
    offers.read.mockRejectedValueOnce(new Error('offline'))
    const context = await designChatContext(
      db(null, { code: '42501' }),
      tenant,
      { send_at: null, draft: null }
    )
    expect(context).toEqual({ brand: null, offers: null, direction: null })
  })

  it('gives the owner’s hard rules, and never answers without them (BRAND-RULES-001)', async () => {
    offers.read.mockResolvedValue(null)
    const read = (rules: { data: unknown; error: unknown }) =>
      designChatContext(db(null, null, rules), tenant, {
        send_at: null,
        draft: null
      })
    const row = {
      id: 'r',
      kind: 'dont',
      rule: 'Never say “cheap”',
      blocked_words: ['cheap'],
      revision: 1
    }
    expect(
      (await read({ data: [row], error: null })).owner_rules
    ).toMatchObject({ never: ['Never say “cheap”'] })
    await expect(
      read({ data: null, error: { code: 'PGRST000' } })
    ).rejects.toThrow('could not be read')
  })

  it('keeps long brand text bounded', async () => {
    offers.read.mockResolvedValueOnce(null)
    const context = await designChatContext(
      db({
        brand_name: 'B',
        positioning: '',
        voice: 'v'.repeat(5000),
        prohibitions: ''
      }),
      tenant,
      { send_at: null, draft: null }
    )
    expect(context.brand?.voice).toHaveLength(900)
    expect(context.brand?.positioning).toBeNull()
  })
})
