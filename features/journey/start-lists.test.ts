import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  live: vi.fn(),
  read: vi.fn(),
  popups: vi.fn()
}))
vi.mock('@/features/popups/lists', () => ({
  liveKlaviyoClient: mocks.live,
  readKlaviyoLists: mocks.read
}))
vi.mock('@/features/popups/data', () => ({ listBrandPopups: mocks.popups }))

import type { BuiltFlow } from './built'
import { startLists } from './start-lists'

const flow = (over: object = {}) =>
  ({
    kind: 'welcome',
    ready: 1,
    emails: [{}],
    save: null,
    ...over
  }) as unknown as BuiltFlow
const read = (over: object = {}) =>
  startLists({} as never, 'tenant', flow(over))
const popup = (status: string, id: string | null) => ({
  popup: { status, content: { list: id ? { id } : null } }
})
const news = { id: 'LstNews', name: 'Newsletter', optIn: 'single' }
const vip = { id: 'LstVip', name: 'VIP', optIn: 'double' }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.live.mockResolvedValue({ client: {} })
  mocks.read.mockResolvedValue({ lists: [news, vip], sample: false })
  mocks.popups.mockResolvedValue([])
})

describe('the lists that can start a flow (FLOW-109)', () => {
  it('are read only when the owner can save a flow that needs one', async () => {
    for (const over of [
      { kind: 'cart' },
      { ready: 0 },
      { save: { state: 'saved' } },
      { save: { state: 'saving' } }
    ])
      expect(await read(over)).toBeNull()
    expect(mocks.live).not.toHaveBeenCalled()
  })

  it('suggests the list of the popup that is on, and never a guess', async () => {
    expect(await read()).toEqual({
      lists: [
        { id: 'LstNews', name: 'Newsletter' },
        { id: 'LstVip', name: 'VIP' }
      ],
      preferred: null
    })
    mocks.popups.mockResolvedValue([
      popup('draft', 'LstNews'),
      popup('published', null),
      popup('published', 'LstVip')
    ])
    expect((await read())!.preferred).toBe('LstVip')
    // A list that Klaviyo no longer has is no suggestion.
    mocks.popups.mockResolvedValue([popup('published', 'LstGone')])
    expect((await read())!.preferred).toBeNull()
  })

  it('goes on with the list the owner chose before', async () => {
    mocks.popups.mockResolvedValue([popup('published', 'LstNews')])
    const read = await startLists(
      {} as never,
      'tenant',
      flow({ save: { state: 'paused', list: 'LstVip' } })
    )
    expect(read!.preferred).toBe('LstVip')
  })

  it('asks for the list a half-finished save started with, by its id', async () => {
    await read({ save: { state: 'paused', list: 'LstVip' } })
    expect(mocks.read).toHaveBeenCalledWith({}, 'LstVip')
  })

  it('never calls the first one the only one when there are more', async () => {
    mocks.read.mockResolvedValue({ lists: [news], sample: false, more: true })
    expect(await read()).toMatchObject({ preferred: null, more: true })
  })

  it('takes the only list there is, also without the popups', async () => {
    mocks.read.mockResolvedValue({ lists: [news], sample: false })
    mocks.popups.mockRejectedValue(new Error('down'))
    expect((await read())!.preferred).toBe('LstNews')
  })

  it('says why the lists are missing', async () => {
    mocks.read.mockResolvedValue({
      lists: [],
      sample: false,
      error: 'Klaviyo did not answer.'
    })
    expect(await read()).toMatchObject({
      error: 'Klaviyo did not answer. Reload this page to try again.'
    })
    mocks.live.mockResolvedValue({ error: 'Klaviyo is not connected live.' })
    expect((await read())!.error).toContain('Connect your own Klaviyo account')
  })
})
