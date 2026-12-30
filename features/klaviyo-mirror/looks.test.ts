// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { CampaignCard } from '@/features/campaign-workspace/contracts'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { applyEmailLooks, lookDue, looksPerPull, readEmailLooks } from './looks'

vi.mock('server-only', () => ({}))

type Row = Record<string, unknown>
const now = Date.parse('2026-12-30T12:00:00Z')
const T = '00000000-0000-0000-0000-000000000001'
const letter = '<p>Hi Sam, I made this balm for my own kitchen first.</p>'
const banner = '<img src="https://x.test/hero.png" width="600">'

function fakeDb(rows: { mirror?: Row[]; sent?: Row[]; looks?: Row[] }) {
  const saved: Row[] = []
  const answer = (table: string) =>
    table === 'klaviyo_history'
      ? { sent: rows.sent ?? [] }
      : table === 'klaviyo_campaigns'
        ? (rows.mirror ?? [])
        : (rows.looks ?? [])
  const from = (table: string) => {
    const q = {
      select: () => q,
      eq: () => q,
      in: () => q,
      order: () => q,
      limit: () => q,
      maybeSingle: () => q,
      upsert: (added: Row[]) => {
        saved.push(...added)
        return Promise.resolve({ error: null })
      },
      then: (done: (v: unknown) => void) =>
        done({ data: answer(table), error: null })
    }
    return q
  }
  return { db: { from } as unknown as SupabaseClient<Database>, saved }
}

/** Klaviyo with one template per message: `T` and the message's id. */
function klaviyo(html: Record<string, string | KlaviyoError>) {
  const get = vi.fn(async (path: string) => {
    const template = /^\/api\/templates\/T(\w+)\?/.exec(path)?.[1]
    if (template) {
      const found = html[template]
      if (found instanceof KlaviyoError) throw found
      return {
        data: {
          type: 'template',
          id: `T${template}`,
          attributes: { editor_type: 'CODE', html: found ?? '', updated: null }
        }
      }
    }
    const message = /campaign-messages\/(\w+)\//.exec(path)![1]
    return {
      data: [
        {
          type: 'campaign-variation',
          id: 'V1',
          attributes: {
            definition: {
              details: { channel: 'email', template_id: `T${message}` }
            }
          }
        }
      ]
    }
  })
  return { client: { get } as unknown as KlaviyoClient, get }
}
const sent = (id: string, send_at = '2026-12-09T10:00:00Z') => ({
  message_id: id,
  status: 'sent',
  send_at,
  channel: 'email'
})

describe('CAMP-LOOK-001: the look of each Klaviyo email', () => {
  it('reads each new email once, also those only in the history', async () => {
    const { db, saved } = fakeDb({
      mirror: [
        sent('A'),
        sent('B'),
        sent('Known'),
        { ...sent('Sms'), channel: 'sms' }
      ],
      sent: [{ id: 'Old', sentAt: '2026-03-01T10:00:00Z' }],
      looks: [
        {
          message_id: 'Known',
          look: 'text',
          tries: 0,
          checked_at: '2026-12-10T00:00:00Z'
        }
      ]
    })
    const { client, get } = klaviyo({ A: letter, B: banner, Old: banner })
    const changed = await readEmailLooks(
      db,
      T,
      client,
      new Map([['A', 'TA']]),
      () => true,
      now
    )
    expect(changed).toBe(3)
    expect(saved.map((r) => [r.message_id, r.look, r.tenant_id])).toEqual([
      ['A', 'text', T],
      ['B', 'design', T],
      ['Old', 'design', T]
    ])
    // A's template was already listed: one question less.
    expect(get).toHaveBeenCalledTimes(5)
  })

  it('counts a try for an email Klaviyo refuses, keeps what was known, and blames none while Klaviyo is down', async () => {
    const refused = new KlaviyoError('rejected', { endpoint: '/', status: 404 })
    const down = new KlaviyoError('unavailable', { endpoint: '/' })
    const before = {
      message_id: 'Was',
      look: 'text',
      tries: 0,
      // Read as a draft, before it went out.
      checked_at: '2026-12-08T00:00:00Z'
    }
    const { db, saved } = fakeDb({
      mirror: [sent('Gone'), sent('Was')],
      looks: [before]
    })
    const { client } = klaviyo({ Gone: refused, Was: refused })
    expect(
      await readEmailLooks(db, T, client, new Map(), () => true, now)
    ).toBe(0)
    expect(saved).toMatchObject([
      { message_id: 'Gone', look: null, tries: 1 },
      { message_id: 'Was', look: 'text', tries: 0 }
    ])
    const outage = fakeDb({ mirror: [sent('A'), sent('B')] })
    await readEmailLooks(
      outage.db,
      T,
      klaviyo({ A: down, B: down }).client,
      new Map(),
      () => true,
      now
    )
    expect(outage.saved).toEqual([])
  })

  it('leaves out what the calendar does not show, and reads the newest first', async () => {
    const draft = (id: string, created: string, more = {}) => ({
      message_id: id,
      status: 'draft',
      send_at: null,
      channel: 'email',
      archived: false,
      created_in_klaviyo: created,
      ...more
    })
    const { db, saved } = fakeDb({
      mirror: [
        draft('Old', '2026-08-01T00:00:00Z'),
        draft('Archived', '2026-12-29T00:00:00Z', { archived: true }),
        draft('Older', '2026-12-05T00:00:00Z'),
        sent('Sent')
      ]
    })
    const { client } = klaviyo({ Older: letter, Sent: banner })
    await readEmailLooks(db, T, client, new Map(), () => true, now)
    expect(saved.map((r) => r.message_id)).toEqual(['Sent', 'Older'])
  })

  it('stops when the key cannot read emails, and never reads more than its share', async () => {
    const many = Array.from({ length: 40 }, (_, i) => sent(`M${i}`))
    const refused = klaviyo(
      Object.fromEntries(
        many.map((m) => [
          m.message_id,
          new KlaviyoError('missing_scope', { endpoint: '/' })
        ])
      )
    )
    const first = fakeDb({ mirror: many })
    await readEmailLooks(
      first.db,
      T,
      refused.client,
      new Map(),
      () => true,
      now
    )
    expect(first.saved).toEqual([])
    expect(refused.get.mock.calls.length).toBeLessThanOrEqual(8)

    const second = fakeDb({ mirror: many })
    const fine = klaviyo(
      Object.fromEntries(many.map((m) => [m.message_id, letter]))
    )
    await readEmailLooks(second.db, T, fine.client, new Map(), () => true, now)
    expect(second.saved).toHaveLength(looksPerPull)
  })

  it('reads a draft again after a day, and once more after it was sent', () => {
    const known = (checked_at: string, look: 'text' | null = 'text') => ({
      message_id: 'A',
      look,
      tries: look ? 0 : 1,
      checked_at
    })
    const draft = { final: false, at: null }
    expect(lookDue(draft, undefined, now)).toBe(true)
    expect(lookDue(draft, known('2026-12-30T06:00:00Z'), now)).toBe(false)
    expect(lookDue(draft, known('2026-12-29T06:00:00Z'), now)).toBe(true)
    const gone = { final: true, at: Date.parse('2026-12-20T10:00:00Z') }
    expect(lookDue(gone, known('2026-12-20T09:00:00Z'), now)).toBe(true)
    expect(lookDue(gone, known('2026-12-20T11:00:00Z'), now)).toBe(false)
    expect(lookDue(gone, known('2026-12-21T00:00:00Z', null), now)).toBe(true)
    expect(
      lookDue(gone, { ...known('2026-12-21T00:00:00Z', null), tries: 3 }, now)
    ).toBe(false)
  })

  it('gives only Klaviyo’s own cards their kind', async () => {
    const card = (id: string, formatUnknown?: boolean) =>
      ({
        id,
        channel: 'email_design',
        klaviyoMessageId: id,
        formatUnknown
      }) as CampaignCard
    const cards = [card('A', true), card('B', true), card('C', true), card('D')]
    const { db } = fakeDb({
      looks: [
        { message_id: 'A', look: 'text' },
        { message_id: 'B', look: 'design' },
        { message_id: 'C', look: null },
        { message_id: 'D', look: 'text' }
      ]
    })
    await applyEmailLooks(db, T, cards)
    expect(cards.map((c) => [c.channel, !!c.formatUnknown])).toEqual([
      ['email_text', false],
      ['email_design', false],
      ['email_design', true],
      ['email_design', false]
    ])
  })
})
