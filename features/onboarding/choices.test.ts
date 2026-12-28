// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  defaultDirection,
  defaultLetter,
  directionSchema,
  letterChoiceSchema,
  readProductChoices,
  readSetupChoices
} from './choices'

type Db = Parameters<typeof readSetupChoices>[0]
function database(answer: { data: unknown; error: unknown }) {
  const filters: unknown[][] = []
  const chain = {
    select: () => chain,
    eq: (...args: unknown[]) => (filters.push(args), chain),
    maybeSingle: async () => answer,
    limit: async () => answer
  }
  return { filters, db: { from: () => chain } as unknown as Db }
}

describe('what the owner chose in setup (ONB-NEW-001)', () => {
  it('starts from answers that are valid themselves', () => {
    expect(letterChoiceSchema.parse(defaultLetter)).toEqual(defaultLetter)
    expect(directionSchema.parse(defaultDirection)).toEqual(defaultDirection)
  })
  it('takes only a mix of ten emails', () => {
    const mix = { offer: 1, product: 5, education: 0, story: 5 }
    expect(
      directionSchema.safeParse({ ...defaultDirection, mix }).success
    ).toBe(false)
  })
  it('reads the workspace’s own row: the confirmed pages and the answers', async () => {
    const { db, filters } = database({
      data: {
        products_at: '2026-12-28T10:00:00Z',
        customers_at: null,
        angles_at: null,
        words_at: '2026-12-28T10:00:00Z',
        growth_at: null,
        letter: defaultLetter,
        direction: { goal: 'something old' }
      },
      error: null
    })
    expect(await readSetupChoices(db, 'tenant-1')).toEqual({
      confirmed: ['products', 'words'],
      letter: defaultLetter,
      // An answer that no longer fits counts as none.
      direction: null
    })
    expect(filters).toEqual([['tenant_id', 'tenant-1']])
  })
  it('is empty without a row, and throws when it cannot be read', async () => {
    expect(
      await readSetupChoices(database({ data: null, error: null }).db, 't')
    ).toEqual({ confirmed: [], letter: null, direction: null })
    const down = { data: null, error: { code: '42501' } }
    await expect(
      readSetupChoices(database(down).db, 't')
    ).rejects.toMatchObject({ code: '42501' })
    await expect(
      readProductChoices(database(down).db, 't')
    ).rejects.toMatchObject({ code: '42501' })
  })
  it('gives the product choices by product, the workspace’s own', async () => {
    const { db, filters } = database({
      data: [{ product_id: 'p1', choice: 'never' }],
      error: null
    })
    expect([...(await readProductChoices(db, 'tenant-1'))]).toEqual([
      ['p1', 'never']
    ])
    expect(filters).toEqual([['tenant_id', 'tenant-1']])
  })
})
