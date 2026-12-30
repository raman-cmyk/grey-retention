// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { observerGmailTransport, type ObserverImap } from './observer-transport'
import type { ObserverCatalog } from './observer-sheet'
import { manualSubscriptions } from './manual-subscriptions'

const subscriptions = manualSubscriptions([
  [
    'Website',
    '',
    '',
    '',
    'Outcome',
    '',
    '',
    'Brand domain',
    '',
    '',
    'Brand fit'
  ],
  [
    'Northwind',
    '',
    '',
    '',
    'Subscribed',
    '',
    '',
    'northwind.example',
    '',
    '',
    'Exemplary emails'
  ]
])
const user = 'manual-capture@gmail.com'
const raw = (to = user, sender = 'news@northwind.example') =>
  `From: ${sender}\r\nTo: ${to}\r\nMessage-ID: <first@northwind.example>\r\nSubject: First welcome\r\nContent-Type: text/plain\r\n\r\nWelcome`
function setup() {
  let catalog: ObserverCatalog = {
    emails: [],
    brands: subscriptions,
    manual: subscriptions
  }
  const client = {
    on: vi.fn(),
    connect: vi.fn(async () => {}),
    logout: vi.fn(async () => {}),
    list: vi.fn(async () => [
      { path: 'Archive', specialUse: '\\All' },
      { path: 'Spam', specialUse: '\\Junk' }
    ]),
    getMailboxLock: vi.fn(async () => ({ release: vi.fn() })),
    search: vi.fn(async (_query: unknown, _options?: unknown) => {
      void _query
      void _options
      return [71]
    }),
    fetch: vi.fn(async function* (
      _uids: number[],
      _query?: unknown,
      _options?: unknown
    ) {
      void _uids
      void _query
      void _options
      yield {
        uid: 71,
        emailId: '42',
        size: 250,
        internalDate: new Date(),
        envelope: {
          from: [{ address: 'news@northwind.example' }],
          messageId: '<first@northwind.example>'
        }
      }
    }),
    fetchOne: vi.fn(async () => ({ source: Buffer.from(raw()) })),
    messageFlagsAdd: vi.fn()
  }
  const main = {
    ...client,
    usable: true,
    connect: vi.fn(async () => {}),
    logout: vi.fn(async () => {}),
    search: vi.fn(async (_query: unknown, _options?: unknown) => {
      void _query
      void _options
      return [] as number[]
    }),
    fetchOne: vi.fn(async () => ({
      source: Buffer.from(raw('old-capture@gmail.com'))
    }))
  }
  const connect = vi.fn(
    (options: { auth?: { user?: string } }) =>
      (options.auth?.user === user ? client : main) as unknown as ObserverImap
  )
  const transport = observerGmailTransport(
    { user: 'old-capture@gmail.com', password: 'a'.repeat(16) },
    { read: async () => catalog.emails, readCatalog: async () => catalog },
    connect,
    { user, password: 'b'.repeat(16) }
  )
  return {
    client,
    main,
    connect,
    transport,
    setCatalog: (next: ObserverCatalog) => {
      catalog = next
    },
    withdraw: () => {
      catalog = { emails: [], brands: [], manual: [] }
    }
  }
}
afterEach(() => vi.clearAllMocks())
describe('automatic manual email flow', () => {
  it('uses distinct persistent UIDs as consecutive batches import new originals', async () => {
    const { transport, client } = setup()
    client.search.mockResolvedValue([71, 72])
    client.fetch.mockImplementation(async function* () {
      for (const [uid, emailId] of [
        [71, '42'],
        [72, '43']
      ] as const)
        yield {
          uid,
          emailId,
          size: 250,
          internalDate: new Date(),
          envelope: {
            from: [{ address: 'news@northwind.example' }],
            messageId: '<first@northwind.example>'
          }
        }
    })
    const session = await transport.open()
    const first = await session.list({ uidValidity: null, lastUid: 0 }, 1)
    const second = await session.list(
      {
        uidValidity: first.uidValidity,
        lastUid: first.messages[0].uid,
        known: new Set(['observer:manual-2a'])
      },
      1
    )
    expect(first.messages[0].uid).not.toBe(second.messages[0].uid)
    expect(second.messages[0].transportId).toBe('observer:manual-2b')
    await session.close()
  })
  it('discovers and imports a newsletter with no review row, deduplicates folders and never mutates Gmail', async () => {
    const { transport, client, connect } = setup()
    const session = await transport.open()
    const page = await session.list({ uidValidity: null, lastUid: 0 }, 25)
    expect(page.messages).toHaveLength(1)
    expect(page.messages[0].transportId).toBe('observer:manual-2a')
    expect(session.captureDomain?.(page.messages[0].uid)).toBe(
      'northwind.example'
    )
    expect(
      new TextDecoder().decode(
        await session.fetchRaw(page.messages[0].uid, 1000)
      )
    ).toContain('First welcome')
    expect(connect).toHaveBeenCalledTimes(3)
    expect(connect.mock.calls[0]).toBeDefined()
    const next = await session.list(
      {
        uidValidity: page.uidValidity,
        lastUid: page.messages[0].uid,
        known: new Set(['observer:manual-2a'])
      },
      25
    )
    expect(next.messages).toEqual([])
    await session.markProcessed([page.messages[0].uid])
    await session.close()
    expect(client.messageFlagsAdd).not.toHaveBeenCalled()
    expect(client.getMailboxLock).toHaveBeenCalledWith('Archive', {
      readOnly: true
    })
  })
  it('backfills original-mailbox history without a review row, including old mail and aliased recipients', async () => {
    const { transport, main } = setup()
    main.search.mockResolvedValue([71])
    const session = await transport.open()
    const page = await session.list({ uidValidity: null, lastUid: 0 }, 25)
    const original = page.messages.find(
      (m) => m.transportId === 'observer:history-2a'
    )!
    expect(original).toBeDefined()
    // Existing manual originals must keep their previous persisted UID;
    // otherwise the main original could collide with that database key.
    expect(page.messages[0].uid).toBe(72)
    expect(original.uid).toBe(2 ** 40 + 72)
    await expect(session.fetchRaw(original.uid, 1000)).resolves.toBeDefined()
    expect(page.history).toMatchObject({
      complete: true,
      matched: 2,
      pending: 2
    })
    // Every search is sender-only: there is no arrival-date cutoff.
    expect(
      main.search.mock.calls.every(
        ([query]) => !JSON.stringify(query).includes('since')
      )
    ).toBe(true)
    await session.close()
  })
  it('does not redownload selected originals and eventually reaches older mail across metadata pages', async () => {
    const { transport, client, main } = setup()
    client.search.mockResolvedValue([])
    main.search.mockResolvedValue(Array.from({ length: 402 }, (_, i) => i + 1))
    main.fetch.mockImplementation(async function* (uids: number[]) {
      for (const uid of uids)
        yield {
          uid,
          emailId: String(uid),
          size: 250,
          internalDate: new Date('2020-01-01'),
          envelope: {
            from: [{ address: 'news@northwind.example' }],
            messageId: `<${uid}@northwind.example>`
          }
        }
    })
    const known = new Set(
      Array.from(
        { length: 401 },
        (_, i) => 'observer:history-' + (i + 1).toString(16)
      )
    )
    const session = await transport.open()
    const page = await session.list(
      { uidValidity: null, lastUid: 0, known },
      25
    )
    expect(page.messages.map((m) => m.transportId)).toEqual([
      'observer:history-192'
    ])
    expect(page.messages[0].internalDate).toBe('2020-01-01T00:00:00.000Z')
    expect(page.history).toMatchObject({
      complete: true,
      matched: 402,
      known: 401,
      pending: 1
    })
    expect(main.fetch).toHaveBeenCalledTimes(6) // All Mail and Spam, deduplicated
    await session.close()
  })
  it('recognizes already imported review rows when discovering the same original by sender', async () => {
    const { transport, main, client, setCatalog } = setup()
    client.search.mockResolvedValue([])
    main.search.mockResolvedValue([71])
    setCatalog({
      brands: subscriptions,
      manual: subscriptions,
      emails: [
        {
          id: 'reviewed-original',
          domain: 'northwind.example',
          sender: 'news@northwind.example',
          alias: 'old-capture+greyobserver-one@gmail.com',
          gmailId: '2a',
          messageId: '<first@northwind.example>'
        }
      ]
    })
    const session = await transport.open()
    const page = await session.list(
      {
        uidValidity: null,
        lastUid: 0,
        known: new Set(['observer:reviewed-original'])
      },
      25
    )
    expect(page.messages).toEqual([])
    expect(page.history).toMatchObject({ complete: true, known: 1, pending: 0 })
    await session.close()
  })
  it('does not reuse an idle connection left open while the other mailbox is scanned', async () => {
    const { transport, main, client, setCatalog } = setup()
    setCatalog({
      brands: subscriptions,
      manual: subscriptions,
      emails: [
        {
          id: 'known-review',
          domain: 'northwind.example',
          sender: 'news@northwind.example',
          alias: 'old-capture+greyobserver-one@gmail.com',
          gmailId: '01',
          messageId: '<known@northwind.example>'
        }
      ]
    })
    main.connect.mockImplementation(async () => {
      main.usable = true
    })
    main.logout.mockImplementation(async () => {
      main.usable = false
    })
    client.search.mockImplementation(async () => {
      main.usable = false
      return []
    })
    main.search.mockImplementation(async () => {
      if (!main.usable)
        throw Object.assign(new Error('connection closed'), {
          code: 'NoConnection'
        })
      return [71]
    })
    const session = await transport.open()
    const page = await session.list(
      {
        uidValidity: null,
        lastUid: 0,
        known: new Set(['observer:known-review'])
      },
      25
    )
    expect(page.messages.map((m) => m.transportId)).toEqual([
      'observer:history-2a'
    ])
    // Approval reads or a provider pause can also close the current socket.
    main.usable = false
    main.fetchOne.mockImplementation(async () => {
      if (!main.usable)
        throw Object.assign(new Error('connection closed'), {
          code: 'NoConnection'
        })
      return { source: Buffer.from(raw('old-capture@gmail.com')) }
    })
    await expect(
      session.fetchRaw(page.messages[0].uid, 1000)
    ).resolves.toBeDefined()
    expect(main.connect).toHaveBeenCalledTimes(2)
    expect(client.logout).toHaveBeenCalled()
    await session.close()
  })
  it('reports incomplete discovery when its time budget ends, even below the message limit', async () => {
    const { transport, client } = setup()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1000)
    client.fetch.mockImplementation(async function* () {
      clock.mockReturnValue(30_000)
    })
    const session = await transport.open()
    const page = await session.list({ uidValidity: null, lastUid: 0 }, 25)
    expect(page.more).toBe(true)
    expect(page.history?.complete).toBe(false)
    clock.mockRestore()
    await session.close()
  })
  it('rejects an original delivered to a different recipient', async () => {
    const { transport, client } = setup()
    client.fetchOne.mockResolvedValue({
      source: Buffer.from(raw('someone-else@gmail.com'))
    })
    const session = await transport.open()
    const page = await session.list({ uidValidity: null, lastUid: 0 }, 25)
    await expect(session.fetchRaw(page.messages[0].uid, 1000)).rejects.toThrow(
      'observer_identity_mismatch'
    )
    await session.close()
  })
  it('rechecks the subscription before downloading and rejects withdrawn or changed mappings', async () => {
    const { transport, withdraw, client } = setup()
    const session = await transport.open()
    const page = await session.list({ uidValidity: null, lastUid: 0 }, 25)
    withdraw()
    await expect(session.fetchRaw(page.messages[0].uid, 1000)).rejects.toThrow(
      'observer_message_not_approved'
    )
    expect(client.fetchOne).not.toHaveBeenCalled()
    await session.close()
  })
  it('rechecks approval immediately after a successful import, without retaining a positive batch cache', async () => {
    const { transport, withdraw } = setup()
    const session = await transport.open()
    const page = await session.list({ uidValidity: null, lastUid: 0 }, 25)
    await session.fetchRaw(page.messages[0].uid, 1000)
    withdraw()
    await expect(session.fetchRaw(page.messages[0].uid, 1000)).rejects.toThrow(
      'observer_message_not_approved'
    )
    await session.close()
  })
})
