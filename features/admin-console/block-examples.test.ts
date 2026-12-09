// @vitest-environment node
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const allowed = vi.hoisted(() => vi.fn())
vi.mock('@/features/competitors/inbox/observer-access', () => ({
  observerAllowed: allowed
}))
import { blockExamples } from './block-examples'
function db() {
  const rows: Record<string, unknown[]> = {
    library_blocks: [{ id: 'b', geometry_message: 'm' }],
    competitor_emails: [
      { inbox_message_id: 'm', external_id: 'msg:example', synthetic: false }
    ],
    email_sections: [
      {
        inbox_message_id: 'm',
        ordinal: 2,
        html: '<tr><td><script>evil()</script><a href="https://example.com">Shop</a><img src="https://images.example/item.jpg"></td></tr>'
      }
    ],
    library_block_sources: [{ ordinal: 2 }]
  }
  const from = vi.fn((table: string) => {
    const chain: Record<string, unknown> = {
      then: (resolve: (data: unknown) => void) =>
        resolve({ data: rows[table], error: null })
    }
    for (const name of ['select', 'in', 'is', 'eq', 'order', 'limit'])
      chain[name] = () => chain
    chain.maybeSingle = async () => ({ data: rows[table]?.[0], error: null })
    return chain
  })
  return { client: { from } as never, from }
}
beforeEach(() => allowed.mockImplementation(async (rows) => rows))
afterEach(() => vi.resetAllMocks())
describe('admin source section examples', () => {
  it('wraps the exact source section and strips scripts and navigation', async () => {
    const f = db()
    const example = (await blockExamples(f.client, ['b'])).get('b')!
    expect(example).toContain('<table')
    expect(example).toContain('Shop')
    expect(example).toContain('https://images.example/item.jpg')
    expect(example).not.toMatch(/evil|href="https/)
    expect(example).toContain("script-src 'none'")
  })
  it('fails closed when curation approval was withdrawn or unavailable', async () => {
    const f = db()
    allowed.mockResolvedValueOnce([])
    expect((await blockExamples(f.client, ['b'])).size).toBe(0)
    expect(f.from).not.toHaveBeenCalledWith('email_sections')
    allowed.mockRejectedValueOnce(Error('offline'))
    expect((await blockExamples(f.client, ['b'])).size).toBe(0)
  })
})
