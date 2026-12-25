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
    search: vi.fn(async () => [71]),
    fetch: vi.fn(async function* () {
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
  const connect = vi.fn(() => client as unknown as ObserverImap)
  const transport = observerGmailTransport(
    { user: 'old-capture@gmail.com', password: 'a'.repeat(16) },
    { read: async () => catalog.emails, readCatalog: async () => catalog },
    connect,
    { user, password: 'b'.repeat(16) }
  )
  return {
    client,
    connect,
    transport,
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
    expect(connect).toHaveBeenCalledTimes(1)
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
