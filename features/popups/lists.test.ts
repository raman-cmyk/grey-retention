import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { KlaviyoData } from '@/features/klaviyo-data/reader'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  data: vi.fn(),
  client: vi.fn(),
  warn: vi.fn()
}))
vi.mock('@/features/klaviyo-data/reader', () => ({ klaviyoData: mocks.data }))
vi.mock('@/lib/providers/klaviyo/client', async (original) => ({
  ...(await original<typeof import('@/lib/providers/klaviyo/client')>()),
  klaviyoClient: mocks.client
}))
vi.mock('@/lib/logger', () => ({ logger: { warn: mocks.warn } }))

import { liveKlaviyoClient, popupListsPath, readLists } from './lists'

const tenant = '00000000-0000-4000-8000-00000000000a'
const live = { KLAVIYO_MODE: 'live' } as unknown as NodeJS.ProcessEnv

/** A database that answers the member, live-connection and key reads. */
function db(
  connection: { mode: string; status: string } | null,
  key: string,
  member = true
) {
  return {
    auth: {
      getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null })
    },
    from: (table: string) => {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({
          data:
            table === 'tenant_memberships'
              ? member
                ? { id: 'm1' }
                : null
              : connection,
          error: null
        })
      }
      return chain
    },
    rpc: async () => ({ data: key, error: null })
  } as unknown as Parameters<typeof readLists>[0]
}
const connected = db({ mode: 'live', status: 'connected' }, 'pk_live_key')

/** A client whose one GET answers `answer`, or throws it. */
function client(answer: unknown, calls: string[] = []): KlaviyoClient {
  return {
    get: async (path, scope) => {
      calls.push(`${scope} ${path}`)
      if (answer instanceof Error) throw answer
      return answer
    },
    next: async () => null,
    write: async () => null,
    query: async () => null
  }
}

const sample: KlaviyoData = {
  state: 'sample',
  shopify: 'connected',
  snapshot: {
    lists: [
      {
        id: 'SAMPLE1',
        name: 'Newsletter',
        optIn: 'double',
        profileCount: 10,
        created: '',
        updated: ''
      }
    ]
  } as unknown as Extract<KlaviyoData, { state: 'sample' }>['snapshot']
}

beforeEach(() => {
  mocks.data.mockReset()
  mocks.client.mockReset()
  mocks.warn.mockReset()
})

describe('readLists', () => {
  it('gives the sample lists in sample mode and never calls Klaviyo', async () => {
    mocks.data.mockResolvedValue(sample)
    const read = await readLists(connected, tenant, 'Europe/London', {
      ...live,
      KLAVIYO_MODE: 'sample'
    })
    expect(read).toEqual({
      sample: true,
      lists: [{ id: 'SAMPLE1', name: 'Newsletter', optIn: 'double' }]
    })
    expect(mocks.client).not.toHaveBeenCalled()
  })

  it.each([sample, { state: 'not_connected', reason: 'missing' }])(
    'uses the live connection even when the general adapter would return $state',
    async (data) => {
      mocks.data.mockResolvedValue(data)
      mocks.client.mockReturnValue(
        client({
          data: [
            {
              type: 'list',
              id: 'Real1',
              attributes: { name: 'Real list', opt_in_process: 'single_opt_in' }
            }
          ]
        })
      )
      expect(await readLists(connected, tenant, 'Europe/London', live)).toEqual(
        {
          sample: false,
          lists: [{ id: 'Real1', name: 'Real list', optIn: 'single' }]
        }
      )
      expect(mocks.data).not.toHaveBeenCalled()
    }
  )

  it('preserves a live configuration error instead of showing sample lists', async () => {
    mocks.data.mockResolvedValue(sample)
    const read = await readLists(connected, tenant, 'Europe/London', {
      ...live,
      KLAVIYO_API_REVISION: 'unsupported'
    })
    expect(read).toEqual({
      lists: [],
      sample: false,
      error: 'Klaviyo is not switched on for live reading.'
    })
    expect(mocks.client).not.toHaveBeenCalled()
    expect(mocks.data).not.toHaveBeenCalled()
  })

  it('reads the real lists with one GET and maps both opt-in kinds', async () => {
    mocks.data.mockResolvedValue({ state: 'unavailable' })
    const calls: string[] = []
    mocks.client.mockReturnValue(
      client(
        {
          data: [
            {
              type: 'list',
              id: 'Lst001',
              attributes: {
                name: 'Newsletter',
                opt_in_process: 'double_opt_in'
              }
            },
            {
              type: 'list',
              id: 'Lst002',
              attributes: { name: 'VIP', opt_in_process: 'single_opt_in' }
            },
            {
              type: 'list',
              id: 'Lst003',
              attributes: { name: 'Odd', opt_in_process: 'something_new' }
            },
            { type: 'segment', id: 'Seg1', attributes: { name: 'Not a list' } }
          ]
        },
        calls
      )
    )
    const read = await readLists(connected, tenant, 'Europe/London', live)
    expect(read).toEqual({
      sample: false,
      lists: [
        { id: 'Lst001', name: 'Newsletter', optIn: 'double' },
        { id: 'Lst002', name: 'VIP', optIn: 'single' },
        { id: 'Lst003', name: 'Odd', optIn: 'unknown' }
      ]
    })
    expect(calls).toEqual([`lists:read ${popupListsPath}`])
    expect(popupListsPath).toContain('page[size]=50')
    expect(popupListsPath).toContain('fields[list]=name,opt_in_process')
    // The key reaches the client, never the result.
    expect(mocks.client).toHaveBeenCalledWith(
      'pk_live_key',
      expect.objectContaining({ maxWaits: 0 })
    )
    expect(JSON.stringify(read)).not.toContain('pk_live_key')
  })

  it('explains a failed real read in plain words and gives no lists', async () => {
    mocks.data.mockResolvedValue({ state: 'unavailable' })
    mocks.client.mockReturnValue(
      client(
        new KlaviyoError('missing_scope', {
          endpoint: '/api/lists',
          status: 403,
          scope: 'lists:read'
        })
      )
    )
    const read = await readLists(connected, tenant, 'Europe/London', live)
    expect(read.sample).toBe(false)
    expect(read.lists).toEqual([])
    expect(read.error).toMatch(/cannot read lists/)
    expect(read.error).not.toMatch(/403|pk_/)
    expect(mocks.warn).toHaveBeenCalledOnce()
  })

  it('says why when the workspace is not connected live', async () => {
    mocks.data.mockResolvedValue({ state: 'unavailable' })
    const read = await readLists(
      db({ mode: 'sample', status: 'connected' }, 'pk_live_key'),
      tenant,
      'Europe/London',
      live
    )
    expect(read).toEqual({
      lists: [],
      sample: false,
      error: 'Klaviyo is not connected live.'
    })
    expect(mocks.client).not.toHaveBeenCalled()
  })
})

describe('liveKlaviyoClient (the stored key)', () => {
  it('reads the key only for a signed-in active member, or a declared worker', async () => {
    mocks.client.mockReturnValue(client({ data: [] }))
    expect(
      await liveKlaviyoClient(
        db({ mode: 'live', status: 'connected' }, 'pk_live_key', false),
        tenant,
        live
      )
    ).toEqual({ error: 'You are not a member of this workspace.' })
    const noUser = {
      ...(db({ mode: 'live', status: 'connected' }, 'pk') as object),
      auth: { getUser: async () => ({ data: { user: null }, error: null }) }
    } as unknown as Parameters<typeof readLists>[0]
    expect(await liveKlaviyoClient(noUser, tenant, live)).toEqual({
      error: 'Please sign in again.'
    })
    // A worker (the server's own client) declares itself.
    expect(
      await liveKlaviyoClient(noUser, tenant, live, 1000, 'worker')
    ).toHaveProperty('client')
    expect(await liveKlaviyoClient(connected, tenant, live)).toHaveProperty(
      'client'
    )
  })
})
