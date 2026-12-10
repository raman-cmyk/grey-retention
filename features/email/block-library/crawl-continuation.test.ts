// @vitest-environment node
import { afterEach, describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { continueLibraryCrawl } from './crawl-continuation'
const secret = 's'.repeat(40)
function db(data: unknown = null) {
  const chain: Record<string, unknown> = {
    maybeSingle: async () => ({ data, error: null })
  }
  for (const name of ['select', 'eq', 'limit']) chain[name] = () => chain
  return { from: () => chain } as never
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
describe('active-only crawl continuation', () => {
  it('does not send requests when idle, paused or already leased', async () => {
    vi.stubEnv('CRON_SECRET', secret)
    const call = vi.fn()
    vi.stubGlobal('fetch', call)
    expect(await continueLibraryCrawl(db())).toBe(false)
    expect(
      await continueLibraryCrawl(
        db({
          id: 'run',
          lease_until: new Date(Date.now() + 30000).toISOString()
        })
      )
    ).toBe(false)
    expect(call).not.toHaveBeenCalled()
  })
  it('uses only the configured app origin and rejects redirects for its credential', async () => {
    vi.stubEnv('CRON_SECRET', secret)
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://gros.example')
    const call = vi.fn<typeof fetch>(async () => new Response('{}'))
    vi.stubGlobal('fetch', call)
    expect(
      await continueLibraryCrawl(db({ id: 'run', lease_until: null }))
    ).toBe(true)
    expect(String(call.mock.calls[0]?.[0])).toBe(
      'https://gros.example/api/internal/library-crawl'
    )
    expect(call.mock.calls[0]?.[1]).toMatchObject({
      redirect: 'error',
      headers: { authorization: `Bearer ${secret}` }
    })
  })
  it('leaves an interrupted chain recoverable without looping failed requests', async () => {
    vi.stubEnv('CRON_SECRET', secret)
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://gros.example')
    const call = vi.fn(async () => {
      throw Error('network')
    })
    vi.stubGlobal('fetch', call)
    expect(
      await continueLibraryCrawl(db({ id: 'run', lease_until: null }))
    ).toBe(false)
    expect(call).toHaveBeenCalledTimes(1)
  })
})
