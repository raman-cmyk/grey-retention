// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/features/campaign-workspace/data', () => ({
  campaignCalendar: vi.fn()
}))
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { pageLinks } from './app-pages'
import { readEarlierChats, searchWords } from './earlier-chats'
import { packQuestion } from './message-context'

const tenant = '00000000-0000-4000-8000-000000000101'
const he = '00000000-0000-4000-8000-000000000201'
const mate = '00000000-0000-4000-8000-000000000202'
const chat = (n: number) => `00000000-0000-4000-8000-00000000030${n}` as const
type Row = Record<string, string | number>
const chats: Row[] = [
  { n: 1, creator_id: he, visibility: 'private', title: 'This chat' },
  { n: 2, creator_id: he, visibility: 'private', title: 'Candle ideas' },
  { n: 3, creator_id: mate, visibility: 'private', title: 'Mate only' },
  { n: 4, creator_id: mate, visibility: 'shared', title: 'Team sale plan' },
  { n: 5, creator_id: he, visibility: 'shared', title: 'His shared chat' },
  { n: 6, creator_id: he, visibility: 'private', title: 'Other store' }
].map(({ n, ...c }) => ({
  ...c,
  id: chat(n),
  tenant_id: n === 6 ? 'another' : tenant,
  created_at: `2026-12-0${n}T00:00:00Z`
}))
let index = 0
const said = (
  n: number,
  role: 'user' | 'assistant',
  body: string,
  at: string,
  actor = he
): Row => ({
  conversation_id: chat(n),
  tenant_id: n === 6 ? 'another' : tenant,
  role,
  actor_id: actor,
  body,
  created_at: at,
  message_index: ++index
})
const reply = (text: string) =>
  JSON.stringify({
    format: 'gros-answer-v1',
    blocks: [{ type: 'text', text }],
    source: 'Based on this conversation.'
  })
const messages = [
  said(2, 'user', 'Ideas for the soy candle?', '2026-12-20T10:00:00Z'),
  said(
    2,
    'assistant',
    reply('Send “Light the evening” to candle buyers.'),
    '2026-12-20T10:00:00Z'
  ),
  said(
    2,
    'user',
    packQuestion('Yes, do that on Friday', 'Selected date: secret context'),
    '2026-12-21T10:00:00Z'
  ),
  said(3, 'user', 'My private candle worry', '2026-12-22T10:00:00Z', mate),
  said(4, 'user', 'Candle sale is 20% off', '2026-12-23T10:00:00Z', mate),
  said(5, 'user', 'Shared candle note', '2026-12-24T10:00:00Z'),
  said(6, 'user', 'Another store candle', '2026-12-24T11:00:00Z')
]

/** A small table reader, so the filters themselves are tested. */
function database(rows = { conversations: chats, chat_messages: messages }) {
  const from = (table: keyof typeof rows) => {
    let found = [...rows[table]]
    const orders: [string, boolean][] = []
    const text = (r: Row, c: string) => String(r[c])
    const query = {
      select: () => query,
      eq: (c: string, v: string) => keep((r) => r[c] === v),
      neq: (c: string, v: string) => keep((r) => r[c] !== v),
      in: (c: string, v: string[]) => keep((r) => v.includes(text(r, c))),
      gt: (c: string, v: string) =>
        keep((r) => Date.parse(text(r, c)) > Date.parse(v)),
      lte: (c: string, v: string) =>
        keep((r) => Date.parse(text(r, c)) <= Date.parse(v)),
      or: (filter: string) =>
        keep((r) =>
          filter.split(',').some((part) => {
            const [c, op, v] = part.split('.') as [string, string, string]
            return op === 'ilike'
              ? text(r, c).toLowerCase().includes(v.slice(1, -1))
              : text(r, c) === v
          })
        ),
      order: (c: string, { ascending }: { ascending: boolean }) => (
        orders.push([c, ascending]),
        query
      ),
      maybeSingle: async () => ({ data: found[0] ?? null, error: null }),
      limit: async (n: number) => ({
        data: found
          .toSorted((a, b) => {
            for (const [c, up] of orders)
              if (a[c] !== b[c]) return (a[c]! < b[c]! ? -1 : 1) * (up ? 1 : -1)
            return 0
          })
          .slice(0, n),
        error: null
      })
    }
    const keep = (test: (r: Row) => boolean) => {
      found = found.filter(test)
      return query
    }
    return query
  }
  return { from } as unknown as SupabaseClient<Database>
}
const reader = { tenant, actor: he, timezone: 'America/New_York' }
const read = async (
  question: object | string | null,
  {
    id = null,
    from = 1,
    db = database()
  }: {
    id?: string | null
    from?: number
    db?: SupabaseClient<Database>
  } = {}
) =>
  (await readEarlierChats(
    db,
    { ...reader, chat: chat(from) },
    {
      id,
      question:
        question && typeof question === 'object'
          ? JSON.stringify(question)
          : question
    }
  )) as {
    error?: string
    note: string
    left_out: number
    chats: {
      id: string
      title: string
      open?: string
      shared?: boolean
      messages: { day: string; who: string; text: string }[]
    }[]
  }
const titles = (r: { chats: { title: string }[] }) =>
  r.chats.map((c) => c.title)

describe('earlier chats (GROS-SMART-003)', () => {
  it('finds what was said, by whom and on which day, newest chat first', async () => {
    const found = await read({ search: 'candle' })
    expect(titles(found)).toEqual([
      'His shared chat',
      'Team sale plan',
      'Candle ideas'
    ])
    expect(found.chats[1]).toMatchObject({
      shared: true,
      messages: [{ who: 'a teammate', text: 'Candle sale is 20% off' }]
    })
    expect(found.chats[2]!.messages).toEqual([
      { day: '2026-12-20', who: 'he', text: 'Ideas for the soy candle?' },
      {
        day: '2026-12-20',
        who: 'you (GROS)',
        text: expect.stringContaining('Send “Light the evening” to candle')
      }
    ])
    // The button to that chat is made from this read, never by the model.
    const tool = { name: 'earlier_chats' as const, question: null, id: null }
    expect(pageLinks([found.chats[2]!.open!], [{ data: found, tool }])).toEqual(
      [{ href: `/gros?chat=${chat(2)}`, label: 'Open Candle ideas' }]
    )
  })

  it('never reads a teammate’s private chat or another store', async () => {
    for (const question of [null, { search: 'candle' }, { from: '2026-12-01' }])
      expect(JSON.stringify(await read(question))).not.toMatch(
        /worry|Mate only|Another store|Other store/
      )
    for (const n of [3, 6])
      expect((await read(null, { id: chat(n) })).error).toMatch(/not among/)
  })

  it('reads no private chat from a shared one, his own included', async () => {
    const found = await read({ search: 'candle' }, { from: 5 })
    expect(titles(found)).toEqual(['Team sale plan'])
    expect(found.note).toMatch(/private chats stay private/)
    expect((await read(null, { from: 5, id: chat(2) })).error).toMatch(
      /not among/
    )
    // A chat that cannot be checked counts as shared.
    const missing = await readEarlierChats(database(), reader, {
      id: null,
      question: null
    })
    expect(JSON.stringify(missing)).not.toContain('Candle ideas')
  })

  it('keeps to the days asked for, on the store’s clock', async () => {
    const late = [
      ...messages,
      // 20 December, 11 in the evening in New York.
      said(2, 'user', 'Late night thought', '2026-12-21T04:00:00Z')
    ]
    const db = database({ conversations: chats, chat_messages: late })
    const day = await read({ from: '2026-12-20', to: '2026-12-20' }, { db })
    expect(day.chats.flatMap((c) => c.messages.map((m) => m.text))).toEqual([
      'Ideas for the soy candle?',
      expect.stringContaining('Light the evening'),
      'Late night thought'
    ])
  })

  it('reads one chat without the hidden screen context', async () => {
    const one = await read(null, { id: chat(2) })
    expect(one.chats[0]!.messages.at(-1)!.text).toBe('Yes, do that on Friday')
    expect(JSON.stringify(one)).not.toContain('secret context')
  })

  it('reads this chat only where the history stops, or from its beginning', async () => {
    const long = Array.from({ length: 30 }, (_, i) =>
      said(
        1,
        'user',
        `Message ${i + 1}.`,
        `2026-12-25T10:${String(i).padStart(2, '0')}:00Z`
      )
    )
    const db = database({ conversations: chats, chat_messages: long })
    const older = await read(null, { id: 'this_chat', db })
    expect(older.chats[0]).toMatchObject({ id: 'this_chat' })
    expect(older.chats[0]!.open).toBeUndefined()
    const texts = older.chats[0]!.messages.map((m) => m.text)
    expect([texts[0], texts.at(-1), texts.length]).toEqual([
      'Message 1.',
      'Message 17.',
      17
    ])
    const start = await read({ start: true }, { id: 'this_chat', db })
    expect(start.chats[0]!.messages[0]!.text).toBe('Message 1.')
  })

  it('asks for a word when the search has none, and cuts no emoji in two', async () => {
    expect(await read({ search: '€5' })).toEqual({
      error: expect.stringContaining('at least one word')
    })
    const party = [
      said(
        2,
        'user',
        `${'😀'.repeat(200)} candle ${'😀'.repeat(300)}`,
        '2026-12-25T10:00:00Z'
      )
    ]
    for (let shift = 0; shift < 2; shift++) {
      party[0]!.body = 'x'.repeat(shift) + party[0]!.body
      const found = await read(
        { search: 'candle' },
        { db: database({ conversations: chats, chat_messages: party }) }
      )
      const text = found.chats[0]!.messages[0]!.text
      expect(text).toContain('candle')
      expect(text.isWellFormed()).toBe(true)
    }
  })

  it('stays inside the size limit and counts what it left out', async () => {
    const big = Array.from({ length: 80 }, (_, i) =>
      said(
        2,
        i % 2 ? 'assistant' : 'user',
        i % 2 ? reply(`${i} ${'w'.repeat(2000)}`) : `${i} ${'q'.repeat(2000)}`,
        new Date(Date.UTC(2026, 11, 20, 10, i)).toISOString()
      )
    )
    const db = database({ conversations: chats, chat_messages: big })
    const all = await read(null, { id: chat(2), db })
    expect(JSON.stringify(all).length).toBeLessThan(9_001)
    const kept = all.chats[0]!.messages
    expect(kept.length).toBeGreaterThan(5)
    expect(kept.length + all.left_out).toBe(80)
    // The newest stay; from the start, the oldest do.
    expect(kept.at(-1)!.text).toMatch(/^79 /)
    const start = await read({ start: true }, { id: chat(2), db })
    expect(start.chats[0]!.messages[0]!.text).toMatch(/^0 /)
  })

  it('says nothing was found instead of guessing, and takes loose words', async () => {
    const none = await read({ search: 'umbrella' })
    expect(none).toMatchObject({ chats: [], left_out: 0 })
    expect(none.note).toMatch(/Nothing found/)
    // A word that only the stored form of a reply has is no match.
    expect((await read({ search: 'blocks' })).chats).toEqual([])
    expect(titles(await read('soy candle'))[0]).toBe('Candle ideas')
    expect((await read({ from: 'last week' })).error).toMatch(/YYYY-MM-DD/)
    expect((await read(null, { id: 'nonsense' })).error).toBeTruthy()
  })

  it('puts only letters and digits into a filter', () => {
    expect(searchWords('50% off, (candle).or.x:"a" ช็อกโกแลต Ä')).toEqual([
      '50',
      'off',
      'candle',
      'or',
      'ช็อกโกแลต'
    ])
    expect(searchWords(undefined)).toEqual([])
  })
})
