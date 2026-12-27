// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({ client: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.client }))
import { emailChoice } from './data'

const importId = '00000000-0000-4000-8000-000000000701'

/** A session whose reads answer per table, whatever the filters. */
function db(tables: Record<string, unknown>) {
  return {
    from: (table: string) => {
      const answer = { data: tables[table] ?? null, error: null }
      const chain: Record<string, unknown> = {
        maybeSingle: async () => answer,
        limit: async (n: number) => ({
          ...answer,
          data: Array.isArray(answer.data)
            ? answer.data.slice(0, n)
            : answer.data
        })
      }
      for (const op of ['select', 'eq', 'gt', 'order']) chain[op] = () => chain
      return chain
    }
  }
}

afterEach(() => vi.unstubAllEnvs())

it('offers 50 products to feature and never an add-on (ONB-202)', async () => {
  vi.stubEnv('AUTH_MODE', '')
  const addOns = ['Gift Card', 'Order Protection', 'Tip']
  mocks.client.mockResolvedValue(
    db({
      reference_imports: { id: importId },
      products: [
        ...addOns.map((title) => ({ id: title, title })),
        ...Array.from({ length: 60 }, (_, i) => ({
          id: `p${i}`,
          title: `Shirt ${i}`
        }))
      ]
    })
  )
  const { data, error } = await emailChoice('tenant-1', importId)
  expect(error).toBeNull()
  expect(data!.products).toHaveLength(50)
  expect(data!.products[0]).toEqual({ id: 'p0', title: 'Shirt 0' })
})
