// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { checkCopy } from '@/features/copy-qa/check'
import type { Database } from '@/lib/supabase/database.types'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  ownerDeliveryWords,
  relativeDates,
  statedDelivery
} from './owner-words'

const emptyFacts = {
  freeShipping: null,
  deliveryDays: null,
  returnDays: null,
  guaranteeDays: null,
  approvedClaims: [],
  bannedPhrases: [],
  reviewsVerified: false
}
const tuesday = '2026-12-29'
const rules = (text: string, ownerDelivery?: string) =>
  checkCopy({
    draft: { subject: '', preview: '', blocks: [{ id: '0', text }] },
    facts: emptyFacts,
    maxDiscountPercent: 10,
    codes: [],
    productNames: [],
    sendAt: '2026-12-29T12:00:00Z',
    ...(ownerDelivery ? { ownerDelivery } : {})
  }).failures.map((f) => f.rule)

describe('GROS-ASK-002: what the owner said about orders', () => {
  it('reads a relative day as its date', () => {
    expect(relativeDates('up to next friday', tuesday)).toEqual([
      'Friday, January 8'
    ])
    expect(relativeDates('by Friday', tuesday)).toEqual(['Friday, January 1'])
    expect(relativeDates('arrive Friday next week', tuesday)).toEqual([
      'Friday, January 8'
    ])
    expect(relativeDates('until Friday, January 8', tuesday)).toEqual([])
    expect(relativeDates('tomorrow', tuesday)).toEqual([
      'Wednesday, December 30'
    ])
  })
  it('lets a draft name his delivery date, and no other', () => {
    const said = statedDelivery(
      'say sorry, their order will take up to next friday to deliver',
      tuesday
    )
    const late = 'Your order will be delivered by Friday, January 8.'
    expect(rules(late)).toContain('delivery_promise')
    expect(rules(late, said)).not.toContain('delivery_promise')
    expect(
      rules('Your order will be delivered by Monday, January 4.', said)
    ).toContain('delivery_promise')
  })
  it('takes no question and nothing about something else', () => {
    expect(statedDelivery('Can orders arrive by Friday?', tuesday)).toBe('')
    for (const text of [
      'Plan a sale for Friday.',
      'Send an email on Friday to everyone who placed orders in December',
      'Write 2 emails about late orders',
      'Tell customers when orders arrive, is it by Friday',
      'Only send it to people with orders from December'
    ])
      expect(statedDelivery(text, tuesday)).toBe('')
  })
  it('confirms no free shipping and no refund', () => {
    const said = statedDelivery(
      'Orders take until next Friday. Give a full refund and free shipping.',
      tuesday
    )
    expect(said).toContain('January 8')
    expect(rules('Enjoy free shipping.', said)).toContain('shipping_claim')
    expect(rules('Get a full refund.', said)).toContain('returns_claim')
  })
  it('reads only the messages of the person who confirmed the work', async () => {
    const asked: Record<string, [string, unknown][]> = {}
    const rows: Record<string, unknown> = {
      gros_work_items: { conversation_id: 'chat', confirmed_by: 'owner' },
      tenants: { timezone: 'America/New_York' },
      chat_messages: [
        {
          body: 'Only send it to people with orders from December',
          created_at: '2026-12-29T16:00:00Z'
        },
        {
          body: 'orders come by next friday',
          created_at: '2026-12-29T15:00:00Z'
        }
      ]
    }
    const db = {
      from: (table: string) => {
        const filters: [string, unknown][] = (asked[table] = [])
        const query = {
          select: () => query,
          order: () => query,
          eq: (key: string, value: unknown) => {
            filters.push([key, value])
            return query
          },
          limit: async () => ({ data: rows[table] }),
          maybeSingle: async () => ({ data: rows[table] })
        }
        return query
      }
    } as unknown as SupabaseClient<Database>
    expect(await ownerDeliveryWords(db, 'tenant', 'work')).toContain(
      'Friday, January 8'
    )
    expect(asked.chat_messages).toEqual([
      ['tenant_id', 'tenant'],
      ['conversation_id', 'chat'],
      ['actor_id', 'owner'],
      ['role', 'user']
    ])
  })
})
