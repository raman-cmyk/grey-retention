// @vitest-environment node
import { generateKeyPairSync } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const service = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: service }))
import {
  selectedObserverRows,
  selectedObserverBrands,
  observerSelection,
  selectionVersion,
  type ObserverEmail
} from './observer-sheet'
import { observerGmailTransport, type ObserverImap } from './observer-transport'
import { observerAllowed } from './observer-access'
import { messageKey } from './addresses'
import { inboxConfig } from './config'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})
const headers = Array.from({ length: 22 }, () => '')
for (const [i, v] of [
  [0, 'Email ID'],
  [1, 'Brand ID'],
  [2, 'Domain'],
  [6, 'Audit alias'],
  [7, 'Gmail message ID'],
  [8, 'RFC822 Message-ID'],
  [12, 'Human rating'],
  [13, 'Reviewer'],
  [21, 'Schema version']
] as const)
  headers[i] = v
const entry: ObserverEmail = {
  id: 'email-1',
  domain: 'northwind.example',
  alias: 'capture+greyobserver-12345678901234567890123456789012@gmail.com',
  sender: 'news@northwind.example',
  gmailId: 'ffffffffffffffff',
  messageId: '<message@northwind.example>'
}
function row(rating = 'Exemplary', reviewer = 'Reviewer') {
  const r = Array.from({ length: 22 }, () => '')
  r[0] = entry.id
  r[1] = 'brand-1'
  r[2] = entry.domain
  r[4] = entry.sender
  r[6] = entry.alias
  r[7] = entry.gmailId
  r[8] = entry.messageId
  r[12] = rating
  r[13] = reviewer
  r[21] = 'observer-email-review-v1'
  return r
}
const brandHeaders = [
  'Brand ID',
  'Domain',
  'Brand rating',
  'Reviewer',
  'Review notes',
  'Collected emails',
  'Open brand emails',
  'Data issue',
  'Schema version'
]
const brandRow = (rating: unknown = 'Exemplary', reviewer = 'Reviewer') => [
  'brand-1',
  entry.domain,
  rating,
  reviewer,
  '',
  '',
  '',
  '',
  'observer-brand-review-v1'
]

describe('brand ratings decide (GROS-INS-003)', () => {
  it('lists an Exemplary brand before any email exists, and removes it when approval changes', () => {
    expect(selectedObserverBrands([brandHeaders, brandRow()])).toEqual([
      { id: 'brand-1', domain: entry.domain }
    ])
    expect(selectedObserverBrands([brandHeaders, brandRow('Good')])).toEqual([])
    expect(
      selectedObserverBrands([brandHeaders, brandRow('Exemplary', ' ')])
    ).toEqual([])
    expect(
      selectedObserverBrands([brandHeaders, brandRow(), brandRow()])
    ).toEqual([])
    expect(() => selectedObserverBrands([[]])).toThrow(
      'observer_sheet_unavailable'
    )
  })
  it('inherits a named brand rating for existing and newly collected emails', () => {
    const inherited = row('', '')
    const newer = [...inherited]
    newer[0] = 'email-new'
    expect(
      selectedObserverRows(
        [headers, inherited, newer],
        [brandHeaders, brandRow()]
      )
    ).toEqual([entry, { ...entry, id: 'email-new' }])
  })
  it('admits every email of an Exemplary brand, whatever its own rating says', () => {
    for (const rating of [
      'Good',
      'Unreviewed',
      'Needs improvement',
      'Unusable',
      'exemplary',
      '3/5'
    ])
      expect(
        selectedObserverRows([headers, row(rating)], [brandHeaders, brandRow()])
      ).toEqual([entry])
    const invalid = row()
    ;(invalid as unknown[])[12] = 46086
    expect(
      selectedObserverRows([headers, invalid], [brandHeaders, brandRow()])
    ).toEqual([entry])
    // The brand's reviewer is the one that counts, not the email's.
    expect(
      selectedObserverRows(
        [headers, row('Exemplary', '')],
        [brandHeaders, brandRow()]
      )
    ).toEqual([entry])
  })
  it('never admits an email rated Exemplary on its own when its brand is not', () => {
    expect(
      selectedObserverRows([headers, row()], [brandHeaders, brandRow('Good')])
    ).toEqual([])
    expect(selectedObserverRows([headers, row()], [brandHeaders])).toEqual([])
  })
  it('withdraws every email of a brand downgraded or no longer rated', () => {
    expect(
      selectedObserverRows(
        [headers, row('', '')],
        [brandHeaders, brandRow('Good')]
      )
    ).toEqual([])
    expect(
      selectedObserverRows([headers, row('', '')], [brandHeaders])
    ).toEqual([])
  })
  it('keeps the earlier email-by-email mode for a workbook without the Brand ratings tab', () => {
    expect(selectedObserverRows([headers, row()])).toEqual([entry])
    expect(selectedObserverRows([headers, row('Good')])).toEqual([])
  })
  it('rejects unnamed, mismatched, duplicate and malformed brand defaults', () => {
    const other = brandRow()
    other[1] = 'other.example'
    const schema = brandRow()
    schema[8] = 'old'
    for (const rows of [
      [brandRow('Exemplary', '')],
      [other],
      [schema],
      [brandRow(), brandRow()]
    ])
      expect(
        selectedObserverRows([headers, row('', '')], [brandHeaders, ...rows])
      ).toEqual([])
    expect(() => selectedObserverRows([headers, row('', '')], [[]])).toThrow(
      'observer_sheet_unavailable'
    )
  })
  it('excludes identified confirmations and transactionals even for an approved brand', () => {
    for (const type of ['confirmation', 'transactional', 'Transactional']) {
      const email = row('', '')
      email[11] = type
      expect(
        selectedObserverRows([headers, email], [brandHeaders, brandRow()])
      ).toEqual([])
    }
  })
})

describe('Observer human selection', () => {
  it('normalizes a legacy display-name sender without weakening human approval', () => {
    const legacy = row()
    legacy[4] = 'Northwind News <NEWS@northwind.example>'
    expect(selectedObserverRows([headers, legacy])).toEqual([entry])
    legacy[12] = 'Good'
    expect(selectedObserverRows([headers, legacy])).toEqual([])
    legacy[12] = 'Exemplary'
    legacy[13] = ''
    expect(selectedObserverRows([headers, legacy])).toEqual([])
  })
  it.each(['', 'Northwind News', 'not-an-address'])(
    'rejects an unusable sender %j before Gmail lookup',
    (sender) => {
      const invalid = row()
      invalid[4] = sender
      expect(selectedObserverRows([headers, invalid])).toEqual([])
    }
  )
  it('requires exact Exemplary, a reviewer and a unique immutable ID; Good never enters', () => {
    expect(selectedObserverRows([headers, row()])).toEqual([entry])
    for (const rating of [
      'Good',
      'Unreviewed',
      'Needs improvement',
      'exemplary',
      ' Exemplary'
    ])
      expect(selectedObserverRows([headers, row(rating)])).toEqual([])
    expect(selectedObserverRows([headers, row('Exemplary', ' ')])).toEqual([])
    expect(selectedObserverRows([headers, row(), row()])).toEqual([])
    expect(() => selectedObserverRows([[], row()])).toThrow(
      'observer_sheet_unavailable'
    )
  })
  it('rejects personal mail and malformed source identity; source order does not reset its cursor', () => {
    const r = row()
    r[6] = 'personal@gmail.com'
    expect(selectedObserverRows([headers, r])).toEqual([])
    const second = { ...entry, id: 'email-2' }
    expect(selectionVersion([entry, second])).toBe(
      selectionVersion([second, entry])
    )
    expect(selectionVersion([entry])).not.toBe(
      selectionVersion([entry, second])
    )
  })
  it('configured-but-incomplete Observer mode never falls back to unfiltered Gmail or a fake inbox', () => {
    expect(inboxConfig({ OBSERVER_SOURCE: 'sheet' }).ready).toBe(false)
    expect(
      inboxConfig({
        OBSERVER_SOURCE: 'typo',
        INBOX_IMAP_USER: 'capture@gmail.com',
        INBOX_IMAP_APP_PASSWORD: 'a'.repeat(16)
      }).ready
    ).toBe(false)
    const c = inboxConfig({
      OBSERVER_SOURCE: 'sheet',
      INBOX_IMAP_USER: 'capture@gmail.com',
      INBOX_IMAP_APP_PASSWORD: 'a'.repeat(16)
    })
    expect(c).toMatchObject({ ready: false, kind: 'gmail_imap' })
  })
  it('signs a read-only Sheet request, respects grid bounds and suppresses provider errors', async () => {
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' }
    })
    const env = {
        OBSERVER_SPREADSHEET_ID: 'sheet-test',
        OBSERVER_SHEETS_SERVICE_ACCOUNT: JSON.stringify({
          client_email: 'reader@example.iam.gserviceaccount.com',
          private_key: privateKey
        })
      },
      urls: string[] = [],
      claims: unknown[] = []
    let brandRating = 'Exemplary',
      includeEmail = true
    const request = vi.fn(
      async (url: string | URL | Request, init?: RequestInit) => {
        urls.push(String(url))
        if (String(url).includes('oauth2.')) {
          const assertion = (init?.body as URLSearchParams).get('assertion')!
          claims.push(
            JSON.parse(
              Buffer.from(assertion.split('.')[1], 'base64url').toString()
            )
          )
          return Response.json({ access_token: 'private-token' })
        }
        if (!String(url).includes('/values:batchGet'))
          return Response.json({
            sheets: [
              {
                properties: {
                  title: 'Email review',
                  gridProperties: { rowCount: 60000, columnCount: 22 }
                }
              },
              {
                properties: {
                  title: 'Brand ratings',
                  gridProperties: { rowCount: 40000, columnCount: 9 }
                }
              }
            ]
          })
        expect(decodeURIComponent(String(url))).toContain('A6:V60000')
        expect(decodeURIComponent(String(url))).toContain('A6:I40000')
        return Response.json({
          valueRanges: [
            { values: includeEmail ? [headers, row('', '')] : [headers] },
            { values: [brandHeaders, brandRow(brandRating)] }
          ]
        })
      }
    )
    const source = observerSelection(env, request as typeof fetch)
    expect(await source.read()).toEqual([entry])
    expect(await source.readCatalog()).toEqual({
      emails: [entry],
      brands: [{ id: 'brand-1', domain: entry.domain }]
    })
    includeEmail = false
    expect(await source.readCatalog()).toEqual({
      emails: [],
      brands: [{ id: 'brand-1', domain: entry.domain }]
    })
    includeEmail = true
    expect(await source.read()).toEqual([entry])
    brandRating = 'Good'
    expect(await source.read()).toEqual([])
    expect(await source.readCatalog()).toEqual({ emails: [], brands: [] })
    expect(urls.filter((u) => u.includes('fields=sheets'))).toHaveLength(1)
    expect(urls.filter((u) => u.includes('oauth2.'))).toHaveLength(1)
    expect(urls.filter((u) => u.includes('/values:batchGet'))).toHaveLength(6)
    expect(claims[0]).toMatchObject({
      scope: 'https://www.googleapis.com/auth/spreadsheets.readonly'
    })
    const failed = observerSelection(
      env,
      vi.fn(
        async () =>
          new Response('credentials in provider error', { status: 500 })
      ) as typeof fetch
    )
    await expect(failed.read()).rejects.toThrow('observer_sheet_unavailable')
  })
})
function fakeClient(raw: string) {
  const client = {
    on: vi.fn(),
    connect: vi.fn(async () => {}),
    list: vi.fn(async () => [
      { path: 'Archive', specialUse: '\\All' },
      { path: 'Spam', specialUse: '\\Junk' },
      { path: 'Trash', specialUse: '\\Trash' }
    ]),
    getMailboxLock: vi.fn(async (path: string) => {
      client.current = path
      return { release: vi.fn() }
    }),
    current: '',
    search: vi.fn(async () => (client.current === 'Archive' ? [71] : [])),
    fetchOne: vi.fn(async (_uid: string, query: { source?: unknown }) =>
      query.source
        ? { source: Buffer.from(raw) }
        : {
            size: Buffer.byteLength(raw),
            internalDate: new Date('2026-11-01T12:00:00Z')
          }
    ),
    logout: vi.fn(async () => {}),
    messageFlagsAdd: vi.fn()
  }
  return client
}
const mime = (to = entry.alias) =>
  `From: ${entry.sender}\r\nTo: ${to}\r\nMessage-ID: ${entry.messageId}\r\nSubject: A newsletter\r\nContent-Type: text/plain\r\n\r\nHello`
describe('Sheet-selected Gmail transport', () => {
  it('leaves time for storage and resumes discovery from its selected-set cursor', async () => {
    let clock = 0
    const time = vi.spyOn(Date, 'now').mockImplementation(() => clock)
    try {
      const rows = [
        entry,
        { ...entry, id: 'email-2' },
        { ...entry, id: 'email-3' }
      ]
      const client = fakeClient(mime())
      client.search.mockImplementation(async () => {
        clock += 400
        return client.current === 'Archive' ? [71] : []
      })
      const session = await observerGmailTransport(
        { user: 'capture@gmail.com', password: 'a'.repeat(16) },
        { read: async () => rows },
        () => client as unknown as ObserverImap
      ).open()
      const page = await session.list({ uidValidity: 1, lastUid: 137 }, 25)
      expect(page.messages.map((m) => m.uid)).toEqual([1, 2])
      expect(page).toMatchObject({ scannedThrough: 2, more: true })
      const next = await session.list(
        { uidValidity: page.uidValidity, lastUid: 2 },
        25
      )
      expect(next.messages.map((m) => m.uid)).toEqual([3])
      expect(next).toMatchObject({ scannedThrough: 3, more: false })
      await session.close()
    } finally {
      time.mockRestore()
    }
  })

  it('imports a legacy display-name row by Message-ID and still refuses another sender', async () => {
    const legacy = row()
    legacy[4] = 'Northwind News <NEWS@northwind.example>'
    legacy[7] = ''
    const source = { read: async () => selectedObserverRows([headers, legacy]) }
    for (const wrongSender of [false, true]) {
      const raw = wrongSender
        ? mime().replace(entry.sender, 'other@northwind.example')
        : mime()
      const client = fakeClient(raw)
      const session = await observerGmailTransport(
        { user: 'capture@gmail.com', password: 'a'.repeat(16) },
        source,
        () => client as unknown as ObserverImap
      ).open()
      await session.list({ uidValidity: null, lastUid: 0 }, 25)
      expect(client.search).toHaveBeenCalledWith(
        { gmailraw: 'rfc822msgid:' + entry.messageId },
        { uid: true }
      )
      if (wrongSender)
        await expect(session.fetchRaw(1, 10000)).rejects.toThrow(
          'observer_identity_mismatch'
        )
      else
        expect(Buffer.from(await session.fetchRaw(1, 10000)).toString()).toBe(
          raw
        )
      await session.close()
    }
  })
  it('fetches an older email approved later, using all 64 bits; never marks it read', async () => {
    const client = fakeClient(mime()),
      source = { read: vi.fn(async () => [entry]) },
      transport = observerGmailTransport(
        { user: 'capture@gmail.com', password: 'a'.repeat(16) },
        source,
        () => client as unknown as ObserverImap
      )
    const session = await transport.open(),
      listing = await session.list({ uidValidity: 7, lastUid: 9999 }, 25)
    expect(listing.messages[0].uid).toBe(1)
    expect(client.search).toHaveBeenCalledWith(
      { emailId: '18446744073709551615' },
      { uid: true }
    )
    expect(Buffer.from(await session.fetchRaw(1, 10000)).toString()).toBe(
      mime()
    )
    expect(session.captureDomain?.(1)).toBe(entry.domain)
    expect(client.getMailboxLock).toHaveBeenCalledWith('Archive', {
      readOnly: true
    })
    await session.markProcessed([1])
    expect(client.messageFlagsAdd).not.toHaveBeenCalled()
    await session.close()
  })
  it('rechecks a downgrade before MIME download, and refuses a wrong recipient', async () => {
    for (const wrongRecipient of [false, true]) {
      const client = fakeClient(
        mime(wrongRecipient ? 'someone@gmail.com' : entry.alias)
      )
      let approved = true
      const session = await observerGmailTransport(
        { user: 'capture@gmail.com', password: 'a'.repeat(16) },
        { read: async () => (approved ? [entry] : []) },
        () => client as unknown as ObserverImap
      ).open()
      await session.list({ uidValidity: null, lastUid: 0 }, 25)
      if (!wrongRecipient) approved = false
      await expect(session.fetchRaw(1, 10000)).rejects.toThrow(
        wrongRecipient
          ? 'observer_identity_mismatch'
          : 'observer_message_not_approved'
      )
      await session.close()
    }
  })
  it('passes emails the inbox already has without a Gmail lookup, so a new one arrives in one poll (INB-OBS-SKIP)', async () => {
    let clock = 0
    const time = vi.spyOn(Date, 'now').mockImplementation(() => clock)
    try {
      const old = Array.from({ length: 90 }, (_, i) => ({
        ...entry,
        id: 'email-' + String(i).padStart(3, '0')
      }))
      const fresh = { ...entry, id: 'email-zzz-new' }
      const client = fakeClient(mime())
      client.search.mockImplementation(async () => {
        clock += 400
        return client.current === 'Archive' ? [71] : []
      })
      const session = await observerGmailTransport(
        { user: 'capture@gmail.com', password: 'a'.repeat(16) },
        { read: async () => [...old, fresh] },
        () => client as unknown as ObserverImap
      ).open()
      // A changed selection starts again from the first row.
      const page = await session.list(
        {
          uidValidity: 1,
          lastUid: 2,
          known: new Set(old.map((e) => 'observer:' + e.id))
        },
        25
      )
      expect(page.messages.map((m) => m.transportId)).toEqual([
        'observer:email-zzz-new'
      ])
      expect(page).toMatchObject({ scannedThrough: 91, more: false })
      // Only the new row was looked up (once per folder).
      expect(client.search).toHaveBeenCalledTimes(3)
      await session.close()
    } finally {
      time.mockRestore()
    }
  })

  it('skips a missing original so a deleted Gmail message cannot block all later entries', async () => {
    const client = fakeClient(mime())
    client.search.mockImplementation(async () => [])
    const session = await observerGmailTransport(
      { user: 'capture@gmail.com', password: 'a'.repeat(16) },
      { read: async () => [entry] },
      () => client as unknown as ObserverImap
    ).open()
    expect(
      (await session.list({ uidValidity: null, lastUid: 0 }, 25)).messages
    ).toEqual([])
    await session.close()
  })
})
describe('GROS display and use gates', () => {
  it('does not read the Sheet when there are no emails to authorize', async () => {
    const read = vi.fn(async () => {
      throw Error('should not request the Sheet')
    })
    expect(await observerAllowed([], { read })).toEqual([])
    expect(read).not.toHaveBeenCalled()
  })
  it('keeps only current Exemplary originals, preserving explicitly synthetic examples', async () => {
    const approved = {
        id: 'approved',
        external_id: 'msg:' + messageKey(entry.messageId, new Uint8Array())
      },
      sample = { id: 'sample', synthetic: true },
      bad = { id: 'bad' }
    expect(
      await observerAllowed([approved, sample, bad], {
        read: async () => [entry]
      })
    ).toEqual([approved, sample])
    expect(await observerAllowed([approved], { read: async () => [] })).toEqual(
      []
    )
  })
  it('uses exact ingestion provenance when an older Sheet row has only a Gmail ID', async () => {
    service.mockReturnValue({
      from: () => ({
        select: () => ({
          in: async () => ({
            data: [{ id: 'm1', transport_id: 'observer:' + entry.id }],
            error: null
          })
        })
      })
    })
    const source = { read: async () => [{ ...entry, messageId: '' }] },
      rows = [{ inbox_message_id: 'm1' }, { inbox_message_id: 'm2' }]
    expect(await observerAllowed(rows, source)).toEqual([rows[0]])
  })
  it('fails closed when the current Sheet cannot be read', async () => {
    await expect(
      observerAllowed([{ external_id: 'msg:x' }], {
        read: async () => {
          throw Error('source offline')
        }
      })
    ).rejects.toThrow('source offline')
  })
})

describe('Manual collector inbox (INB-MANUAL)', () => {
  const manualUser = 'manual.signups@gmail.com'
  const manualRow = () => {
    const r = row()
    r[0] = 'manual-1'
    r[6] = manualUser
    return r
  }

  it('admits a row whose alias is the configured manual inbox, and only then', () => {
    expect(selectedObserverRows([headers, manualRow()])).toEqual([])
    expect(
      selectedObserverRows([headers, manualRow()], undefined, manualUser)
    ).toEqual([{ ...entry, id: 'manual-1', alias: manualUser }])
    // A different plain address is still personal mail.
    const other = manualRow()
    other[6] = 'someone.else@gmail.com'
    expect(
      selectedObserverRows([headers, other], undefined, manualUser)
    ).toEqual([])
    // Brand ratings still decide for manual rows.
    expect(
      selectedObserverRows(
        [headers, manualRow()],
        [brandHeaders, brandRow('Good')],
        manualUser
      )
    ).toEqual([])
  })

  it('reads manual rows from the manual inbox and aliased rows from the main one', async () => {
    const manualEntry = { ...entry, id: 'manual-1', alias: manualUser }
    const main = fakeClient(mime()),
      manual = fakeClient(mime(manualUser))
    const users: string[] = []
    const session = await observerGmailTransport(
      { user: 'capture@gmail.com', password: 'a'.repeat(16) },
      { read: async () => [entry, manualEntry] },
      (o) => {
        const user = (o.auth as { user: string }).user
        users.push(user)
        return (user === manualUser ? manual : main) as unknown as ObserverImap
      },
      { user: manualUser, password: 'b'.repeat(16) }
    ).open()
    const listing = await session.list({ uidValidity: null, lastUid: 0 }, 25)
    expect(listing.messages.map((m) => m.uid)).toEqual([1, 2])
    expect(users).toEqual(['capture@gmail.com', manualUser])
    expect(Buffer.from(await session.fetchRaw(1, 10000)).toString()).toBe(
      mime()
    )
    expect(Buffer.from(await session.fetchRaw(2, 10000)).toString()).toBe(
      mime(manualUser)
    )
    expect(manual.fetchOne).toHaveBeenCalled()
    expect(manual.messageFlagsAdd).not.toHaveBeenCalled()
    await session.close()
    expect(main.logout).toHaveBeenCalled()
    expect(manual.logout).toHaveBeenCalled()
  })

  it('never contacts the manual inbox when no row belongs to it', async () => {
    const main = fakeClient(mime())
    const connect = vi.fn(() => main as unknown as ObserverImap)
    const session = await observerGmailTransport(
      { user: 'capture@gmail.com', password: 'a'.repeat(16) },
      { read: async () => [entry] },
      connect,
      { user: manualUser, password: 'b'.repeat(16) }
    ).open()
    await session.list({ uidValidity: null, lastUid: 0 }, 25)
    expect(connect).toHaveBeenCalledTimes(1)
    await session.close()
  })

  it('scans historical mail in three distinct inboxes and rechecks approval', async () => {
    const third = 'additional@gmail.com'
    const users: string[] = []
    const brands = [{ id: 'one', domain: entry.domain }]
    const session = await observerGmailTransport(
      { user: 'capture@gmail.com', password: 'a'.repeat(16) },
      {
        read: async () => [],
        readCatalog: async () => ({ emails: [], brands })
      },
      (o) => {
        const user = (o.auth as { user: string }).user
        users.push(user)
        return {
          ...fakeClient(mime(user)),
          async *fetch() {
            yield {
              uid: 71,
              emailId: '123',
              envelope: {
                from: [{ address: entry.sender }],
                messageId: entry.messageId
              },
              internalDate: new Date('2020-01-01')
            }
          }
        } as unknown as ObserverImap
      },
      { user: manualUser, password: 'b'.repeat(16) },
      { user: third, password: 'c'.repeat(16) }
    ).open()
    const list = await session.list({ uidValidity: null, lastUid: 0 }, 25)
    expect(users.sort()).toEqual(
      [manualUser, 'capture@gmail.com', third].sort()
    )
    expect(list.messages.map((m) => m.transportId).sort()).toEqual([
      'observer:extra-7b',
      'observer:history-7b',
      'observer:manual-7b'
    ])
    expect(new Set(list.messages.map((m) => m.uid)).size).toBe(3)
    const uid = list.messages.find(
      (m) => m.transportId === 'observer:extra-7b'
    )!.uid
    expect(Buffer.from(await session.fetchRaw(uid, 10000)).toString()).toBe(
      mime(third)
    )
    brands.length = 0
    await expect(session.fetchRaw(uid, 10000)).rejects.toThrow(
      'observer_message_not_approved'
    )
    await session.close()
  })
  it('rejects a malformed manual inbox setting in words', () => {
    const base = {
      INBOX_IMAP_USER: 'capture@gmail.com',
      INBOX_IMAP_APP_PASSWORD: 'a'.repeat(16),
      OBSERVER_SOURCE: 'sheet',
      NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co'
    }
    for (const extra of [
      { INBOX_EXTRA_IMAP_USER: 'another@gmail.com' },
      {
        INBOX_EXTRA_IMAP_USER: 'cap.ture@gmail.com',
        INBOX_EXTRA_IMAP_APP_PASSWORD: 'd'.repeat(16)
      }
    ]) {
      expect(inboxConfig({ ...base, ...extra })).toMatchObject({
        ready: false,
        reason: expect.stringContaining('INBOX_EXTRA_IMAP_USER')
      })
    }
    expect(
      inboxConfig({ ...base, INBOX_MANUAL_IMAP_USER: 'not-an-address' })
    ).toMatchObject({ ready: false })
    expect(
      inboxConfig({
        ...base,
        INBOX_MANUAL_IMAP_USER: manualUser,
        INBOX_MANUAL_IMAP_APP_PASSWORD: 'short'
      })
    ).toMatchObject({ ready: false })
  })
})
