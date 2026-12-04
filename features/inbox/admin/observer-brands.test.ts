// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const supabase = vi.hoisted(() => ({ createClient: vi.fn() }))
const auth = vi.hoisted(() => ({ requireRequestContext: vi.fn() }))
vi.mock('@/lib/supabase/server', () => supabase)
vi.mock('@/features/auth/application/request-context', () => auth)
import type { ObserverEmail } from '../observer-sheet'
import { observerAliasSlug } from '../addresses'
import { idsPerRead, transportIdsPerRead } from '../in-batches'
import { observerBrandsData } from './observer-brands'

afterEach(() => vi.clearAllMocks())

type Answer = { data: unknown; error: unknown }

/**
 * The admin's own client: brands per domain asked for, and the Observer
 * emails GROS has read per transport id asked for; every read is recorded.
 */
function client(
  brands: Record<string, unknown>[],
  read: string[],
  fail: { brands?: boolean; read?: boolean } = {}
) {
  const asked: { table: string; ops: unknown[][] }[] = []
  const from = (table: string) => {
    const call = { table, ops: [] as unknown[][] }
    asked.push(call)
    const chain: Record<string, unknown> = {}
    for (const op of ['select', 'eq', 'in'])
      chain[op] = (...args: unknown[]) => {
        call.ops.push([op, ...args])
        return chain
      }
    chain.then = (resolve: (v: Answer) => unknown) => {
      const batch = call.ops.find((o) => o[0] === 'in')![2] as string[]
      const answer: Answer =
        table === 'competitor_captures'
          ? fail.brands
            ? { data: null, error: { code: 'XX000' } }
            : {
                data: brands.filter((b) => batch.includes(b.domain as string)),
                error: null
              }
          : fail.read
            ? { data: null, error: { code: 'XX000' } }
            : {
                data: batch
                  .filter((id) => read.includes(id))
                  .map((transport_id) => ({ transport_id })),
                error: null
              }
      return Promise.resolve(answer).then(resolve)
    }
    return chain
  }
  return { db: { from }, asked }
}

const on = { OBSERVER_SOURCE: 'sheet' }
const email = (id: string, domain: string) =>
  ({ id, domain }) as unknown as ObserverEmail
const sheet =
  (
    brands: { domain: string; emails: number }[],
    emails: ObserverEmail[] = []
  ) =>
  async () => ({ emails, brands })

describe('observerBrandsData (owner request, 4 Dec 2026)', () => {
  it('lists the Sheet’s Exemplary brands with how many approved emails GROS has read', async () => {
    const { db, asked } = client(
      [
        {
          domain: 'skincare.example',
          brand_name: 'Skincare Example',
          niche: 'beauty',
          alias_slug: 'observer-abc'
        }
      ],
      ['observer:r1', 'observer:r2']
    )
    supabase.createClient.mockResolvedValue(db)
    expect(
      await observerBrandsData(
        on,
        sheet(
          [
            { domain: 'skincare.example', emails: 3 },
            { domain: 'bags.example', emails: 1 }
          ],
          [
            email('r1', 'skincare.example'),
            email('r2', 'skincare.example'),
            email('r3', 'skincare.example'),
            email('r4', 'bags.example')
          ]
        )
      )
    ).toEqual({
      state: 'ready',
      brands: [
        {
          domain: 'skincare.example',
          name: 'Skincare Example',
          approved: 3,
          collected: 2,
          niche: 'beauty',
          aliasSlug: 'observer-abc',
          inGros: true
        },
        {
          domain: 'bags.example',
          name: 'bags.example',
          approved: 1,
          collected: 0,
          niche: null,
          // The alias GROS gives it when its first email arrives.
          aliasSlug: observerAliasSlug('bags.example'),
          inGros: false
        }
      ]
    })
    // Platform admins only: the Sheet is read with the server's credential.
    expect(auth.requireRequestContext).toHaveBeenCalledWith('admin')
    const brands = asked.find((a) => a.table === 'competitor_captures')!
    // Only real brands; a sample brand with the same name never counts.
    expect(brands.ops).toContainEqual(['eq', 'synthetic', false])
    const read = asked.find((a) => a.table === 'inbox_messages')!
    expect(read.ops).toContainEqual([
      'in',
      'transport_id',
      ['observer:r1', 'observer:r2', 'observer:r3', 'observer:r4']
    ])
  })

  it('reads brands 100 domains and emails 50 ids at a time', async () => {
    const { db, asked } = client([], [])
    supabase.createClient.mockResolvedValue(db)
    const many = Array.from({ length: 150 }, (_, i) => ({
      domain: `b${i}.example`,
      emails: 1
    }))
    const emails = many.map((b, i) => email(`r${i}`, b.domain))
    const data = await observerBrandsData(on, sheet(many, emails))
    expect(data).toMatchObject({ state: 'ready' })
    const sizes = (table: string) =>
      asked
        .filter((a) => a.table === table)
        .map((a) => (a.ops.find((o) => o[0] === 'in')![2] as string[]).length)
    expect(sizes('competitor_captures')).toEqual([idsPerRead, 50])
    expect(sizes('inbox_messages')).toEqual([
      transportIdsPerRead,
      transportIdsPerRead,
      transportIdsPerRead
    ])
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

  it('is null when the database or any batch of it cannot be read', async () => {
    const brand = {
      domain: 'skincare.example',
      brand_name: null,
      niche: null,
      alias_slug: 'observer-abc'
    }
    const list = sheet(
      [{ domain: 'skincare.example', emails: 1 }],
      [email('r1', 'skincare.example')]
    )
    supabase.createClient.mockResolvedValue(null)
    expect(await observerBrandsData(on, list)).toBeNull()
    supabase.createClient.mockResolvedValue(
      client([brand], [], { brands: true }).db
    )
    expect(await observerBrandsData(on, list)).toBeNull()
    supabase.createClient.mockResolvedValue(
      client([brand], [], { read: true }).db
    )
    expect(await observerBrandsData(on, list)).toBeNull()
  })
})
