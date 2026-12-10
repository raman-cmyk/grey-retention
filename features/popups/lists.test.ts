import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { KlaviyoData } from '@/features/klaviyo/data/reader'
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
vi.mock('@/features/klaviyo/data/reader', () => ({ klaviyoData: mocks.data }))
vi.mock('@/lib/providers/klaviyo/client', async (original) => ({
  ...(await original<typeof import('@/lib/providers/klaviyo/client')>()),
  klaviyoClient: mocks.client
}))
vi.mock('@/lib/logger', () => ({ logger: { warn: mocks.warn } }))

import { popupListsPath, readLists } from './lists'

const tenant = '00000000-0000-4000-8000-00000000000a'
const live = { KLAVIYO_MODE: 'live' } as unknown as NodeJS.ProcessEnv

/** A database that answers the live-connection and key reads. */
function db(connection: { mode: string; status: string } | null, key: string) {
  return {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: connection, error: null })
          })
        })
      })
    }),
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
    const read = await readLists(connected, tenant, 'Europe/London', live)
    expect(read).toEqual({
      sample: true,
      lists: [{ id: 'SAMPLE1', name: 'Newsletter', optIn: 'double' }]
    })
    expect(mocks.client).not.toHaveBeenCalled()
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
