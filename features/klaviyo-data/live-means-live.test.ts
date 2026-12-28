import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * KLV-LIVE-001: a store connected live was told "Klaviyo: Not connected",
 * because its lists came from the sample reader (`ADAPTER_MODE=fake`) while
 * everything else read the real account (`KLAVIYO_MODE=live`). These tests
 * use the real reader and the real list code together, on purpose: each was
 * right alone, and only the pair was wrong.
 */
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  db: null as unknown,
  adapter: 'fake'
}))
vi.mock('@/lib/env/server', async (original) => ({
  ...(await original<typeof import('@/lib/env/server')>()),
  getServerEnvironment: () => ({
    ADAPTER_MODE: mocks.adapter,
    AUTH_MODE: 'supabase'
  })
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => mocks.db }))
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => null }))
vi.mock('@/lib/providers/klaviyo/client', async (original) => ({
  ...(await original<typeof import('@/lib/providers/klaviyo/client')>()),
  klaviyoClient: () => ({ get: mocks.get, next: async () => null })
}))

import { readLists } from '@/features/popups/lists'

const env = {
  KLAVIYO_MODE: 'live',
  ADAPTER_MODE: 'fake'
} as unknown as NodeJS.ProcessEnv

/** A database with one Klaviyo connection, read as rows or as one row. */
function database(mode: 'live' | 'sample') {
  const row = { provider: 'klaviyo', status: 'connected', mode }
  return {
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: { id: 'm1', ...row }, error: null }),
        then: (done: (r: unknown) => unknown) =>
          Promise.resolve({ data: [row], error: null }).then(done)
      }
      return chain
    },
    rpc: async () => ({ data: 'pk_key', error: null })
  }
}
const read = (tenant: string) =>
  readLists(
    mocks.db as Parameters<typeof readLists>[0],
    tenant,
    'UTC',
    env,
    'LSTnews01'
  )

beforeEach(() => {
  mocks.get.mockReset()
  mocks.get.mockResolvedValue({
    data: [
      {
        type: 'list',
        id: 'Real01',
        attributes: { name: 'Newsletter', opt_in_process: 'single_opt_in' }
      }
    ]
  })
})

describe('a workspace connected live', () => {
  it.each(['fake', 'real'])(
    'reads its real lists with ADAPTER_MODE=%s',
    async (adapter) => {
      mocks.adapter = adapter
      mocks.db = database('live')
      expect(await read(`live-${adapter}`)).toEqual({
        sample: false,
        lists: [{ id: 'Real01', name: 'Newsletter', optIn: 'single' }]
      })
      expect(mocks.get).toHaveBeenCalledOnce()
    }
  )

  it('still gives sample lists to a sample connection', async () => {
    mocks.adapter = 'fake'
    mocks.db = database('sample')
    expect((await read('sample')).sample).toBe(true)
    expect(mocks.get).not.toHaveBeenCalled()
  })
})

describe('ADAPTER_MODE', () => {
  /**
   * It chooses the build's fixture providers. It must never decide whether a
   * store's Klaviyo is live: use `klaviyoMode()` and the workspace's own
   * connection. A new file here needs a reason that is not Klaviyo's state.
   */
  const allowed = [
    'app/api/internal/jobs/route.ts',
    'features/audiences/read-model.ts',
    'features/connections/verifier.ts',
    'features/home/suppress-unengaged.ts',
    'features/integrations/worker.ts',
    'features/journey/read.ts',
    'features/klaviyo-data/reader.ts'
  ]
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? files(join(dir, e.name))
        : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
          ? [join(dir, e.name)]
          : []
    )
  it('is read only where it is allowed', () => {
    const root = process.cwd()
    const using = ['app', 'features']
      .flatMap((d) => files(join(root, d)))
      .filter((f) => /\.ADAPTER_MODE\b/.test(readFileSync(f, 'utf8')))
      .map((f) => relative(root, f).replaceAll('\\', '/'))
      .sort()
    expect(using).toEqual(allowed)
  })
})
