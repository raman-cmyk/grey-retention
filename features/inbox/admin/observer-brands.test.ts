// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const supabase = vi.hoisted(() => ({ createClient: vi.fn() }))
vi.mock('@/lib/supabase/server', () => supabase)
import { observerAliasSlug } from '../addresses'
import { idsPerRead } from '../in-batches'
import { observerBrandsData } from './observer-brands'

afterEach(() => vi.clearAllMocks())

type Answer = { data?: unknown; count?: number | null; error: unknown }

/**
 * The admin's own client: brands per domain asked for, and each brand's
 * email count; every step asked is recorded.
 */
function client(
  brands: Record<string, unknown>[],
  counts: Record<string, number>,
  fail: { brands?: boolean; count?: boolean } = {}
) {
  const asked: { table: string; ops: unknown[][] }[] = []
  const from = (table: string) => {
    const call = { table, ops: [] as unknown[][] }
    asked.push(call)
    const chain: Record<string, unknown> = {}
    for (const op of ['select', 'eq', 'in', 'is'])
      chain[op] = (...args: unknown[]) => {
        call.ops.push([op, ...args])
        return chain
      }
    chain.then = (resolve: (v: Answer) => unknown) => {
      let answer: Answer
      if (table === 'competitor_captures') {
        const batch = call.ops.find((o) => o[0] === 'in')![2] as string[]
        answer = fail.brands
          ? { data: null, error: { code: 'XX000' } }
          : {
              data: brands.filter((b) => batch.includes(b.domain as string)),
              error: null
            }
      } else {
        const id = call.ops.find((o) => o[0] === 'eq')![2] as string
        answer = fail.count
          ? { count: null, error: { code: 'XX000' } }
          : { count: counts[id] ?? 0, error: null }
      }
      return Promise.resolve(answer).then(resolve)
    }
    return chain
  }
  return { db: { from }, asked }
}

const on = { OBSERVER_SOURCE: 'sheet' }
const sheet = (brands: { domain: string; emails: number }[]) => async () => ({
  emails: [],
  brands
})

describe('observerBrandsData (owner request, 4 Dec 2026)', () => {
  it('lists the Sheet’s Exemplary brands with what GROS holds, before and after it holds them', async () => {
    const { db, asked } = client(
      [
        {
          id: 'cap-1',
          domain: 'cocokind.com',
          brand_name: 'Cocokind',
          niche: 'beauty',
          alias_slug: 'observer-abc'
        }
      ],
      { 'cap-1': 12 }
    )
    supabase.createClient.mockResolvedValue(db)
    expect(
      await observerBrandsData(
        on,
        sheet([
          { domain: 'cocokind.com', emails: 29 },
          { domain: 'wandrd.com', emails: 10 }
        ])
      )
    ).toEqual({
      state: 'ready',
      brands: [
        {
          domain: 'cocokind.com',
          name: 'Cocokind',
          approved: 29,
          collected: 12,
          niche: 'beauty',
          aliasSlug: 'observer-abc',
          inGros: true
        },
        {
          domain: 'wandrd.com',
          name: 'wandrd.com',
          approved: 10,
          collected: 0,
          niche: null,
          // The alias GROS gives it when its first email arrives.
          aliasSlug: observerAliasSlug('wandrd.com'),
          inGros: false
        }
      ]
    })
    const brands = asked.find((a) => a.table === 'competitor_captures')!
    // Only real brands; a sample brand with the same name never counts.
    expect(brands.ops).toContainEqual(['eq', 'synthetic', false])
    const emails = asked.find((a) => a.table === 'competitor_emails')!
    // Removed emails are not counted as in GROS.
    expect(emails.ops).toContainEqual(['is', 'removed_at', null])
    expect(emails.ops).toContainEqual(['eq', 'capture_id', 'cap-1'])
  })

  it('reads the brands 100 domains at a time', async () => {
    const { db, asked } = client([], {})
    supabase.createClient.mockResolvedValue(db)
    const many = Array.from({ length: 150 }, (_, i) => ({
      domain: `b${i}.com`,
      emails: 1
    }))
    const data = await observerBrandsData(on, sheet(many))
    expect(data).toMatchObject({ state: 'ready' })
    expect(
      asked
        .filter((a) => a.table === 'competitor_captures')
        .map((a) => (a.ops.find((o) => o[0] === 'in')![2] as string[]).length)
    ).toEqual([idsPerRead, 50])
  })

  it('is off without the Observer source, and unavailable when the Sheet cannot be read', async () => {
    const overview = vi.fn()
    expect(await observerBrandsData({}, overview)).toEqual({ state: 'off' })
    expect(
      await observerBrandsData({ OBSERVER_SOURCE: 'off' }, overview)
    ).toEqual({ state: 'off' })
    expect(overview).not.toHaveBeenCalled()
    expect(
      await observerBrandsData(on, async () => {
        throw Error('observer_sheet_unavailable')
      })
    ).toEqual({ state: 'unavailable' })
    expect(supabase.createClient).not.toHaveBeenCalled()
  })

  it('is null when the database cannot be read', async () => {
    const brand = {
      id: 'cap-1',
      domain: 'cocokind.com',
      brand_name: null,
      niche: null,
      alias_slug: 'observer-abc'
    }
    const list = sheet([{ domain: 'cocokind.com', emails: 1 }])
    supabase.createClient.mockResolvedValue(null)
    expect(await observerBrandsData(on, list)).toBeNull()
    supabase.createClient.mockResolvedValue(
      client([brand], {}, { brands: true }).db
    )
    expect(await observerBrandsData(on, list)).toBeNull()
    supabase.createClient.mockResolvedValue(
      client([brand], {}, { count: true }).db
    )
    expect(await observerBrandsData(on, list)).toBeNull()
  })
})
