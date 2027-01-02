import { describe, expect, it } from 'vitest'
import type { CampaignCard } from '@/features/campaign-workspace/contracts'
import type { AutopilotItem } from './contracts'
import {
  canGive,
  giveWay,
  handChanges,
  hisDays,
  lookAt,
  type Look
} from './hands'

const today = '2027-03-01'
const card = (id: string, more: Partial<CampaignCard> = {}): CampaignCard => ({
  id,
  title: `Campaign ${id}`,
  channel: 'email_design',
  state: 'scheduled',
  date: '2027-03-08',
  time: '10:00',
  subject: null,
  html: null,
  text: null,
  href: '/plan',
  ...more
})
const item = (
  id: string,
  card_id: string | null,
  more: Partial<AutopilotItem> = {}
): AutopilotItem => ({
  id,
  card_id,
  source: 'autopilot',
  answer: 'planned',
  state: card_id ? 'made' : 'open',
  title: `Campaign ${card_id ?? id}`,
  wish: null,
  day: '2027-03-08',
  plan: {},
  tries: 0,
  error: null,
  ...more
})
const look = (
  cards: CampaignCard[],
  items: AutopilotItem[] = [],
  before: Look | null = null,
  more: Partial<Parameters<typeof lookAt>[0]> = {}
) => lookAt({ run: 'r', today, cards, items, before, ...more })
const changes = (
  a: Look,
  cards: CampaignCard[],
  items: AutopilotItem[] = [],
  more: Partial<Parameters<typeof lookAt>[0]> = {}
) => {
  const now = look(cards, items, a, more)
  return { now, list: handChanges(a, now, today) }
}
const rules = { today, weekly: 3, offerGap: 7, sent: [] as string[] }

describe('what the owner changed by hand', () => {
  it('sees nothing on the first look, or after Autopilot starts again', () => {
    const first = look([card('a')])
    expect(handChanges(null, first, today)).toEqual([])
    expect(
      handChanges({ ...first, run: 'old', entries: [] }, first, today)
    ).toEqual([])
  })
  it('sees a campaign he added, and keeps its day also as a draft', () => {
    const { now, list } = changes(look([]), [
      card('a', { state: 'draft', date: '2027-03-10' })
    ])
    expect(list).toMatchObject([{ kind: 'added', day: '2027-03-10' }])
    expect(hisDays(now)).toEqual(['2027-03-10'])
    // On the next visit it is known.
    expect(
      changes(now, [card('a', { state: 'draft', date: '2027-03-10' })]).list
    ).toEqual([])
  })
  it('gives the day back once he skips that draft', () => {
    const { now } = changes(look([]), [card('a', { state: 'draft' })])
    const later = look(
      [card('a', { state: 'draft' })],
      [item('i', 'a', { source: 'draft', answer: 'gros' })],
      now
    )
    expect(hisDays(later)).toEqual([])
  })
  it('does not call its own work a change', () => {
    const planned = look([], [item('i', null)])
    expect(
      changes(
        planned,
        [card('a', { state: 'working' })],
        [item('i', 'a', { title: 'Campaign i' })]
      ).list
    ).toEqual([])
    // It could not be made.
    expect(
      changes(planned, [], [item('i', null, { state: 'failed' })]).list
    ).toEqual([])
    // Made again as another email.
    expect(
      changes(
        look([card('a')], [item('i', 'a')]),
        [card('b')],
        [item('i', 'b')]
      ).list
    ).toEqual([])
  })
  it('sees a move of its own campaign, and never touches that one again', () => {
    const { now, list } = changes(
      look([card('a')], [item('i', 'a')]),
      [card('a', { date: '2027-03-12' })],
      [item('i', 'a')]
    )
    expect(list).toMatchObject([
      { kind: 'moved', from: '2027-03-08', day: '2027-03-12' }
    ])
    expect(canGive(now.entries[0]!, today)).toBe(false)
    expect(
      canGive(
        look(
          [card('a', { date: '2027-03-12' })],
          [item('i', 'a', { day: '2027-03-12' })],
          now
        ).entries[0]!,
        today
      )
    ).toBe(false)
  })
  it('sees one he took out, stopped or changed', () => {
    const a = look([card('a')], [item('i', 'a')])
    expect(changes(a, [], [item('i', 'a')]).list).toMatchObject([
      { kind: 'removed' }
    ])
    expect(
      changes(
        a,
        [card('a', { state: 'ready' })],
        [item('i', 'a', { answer: 'stopped' })]
      ).list
    ).toMatchObject([{ kind: 'removed' }])
    expect(
      changes(a, [card('a')], [item('i', 'a')], {
        edits: new Map([['a', '{"s":"New words"}']])
      }).list
    ).toMatchObject([{ kind: 'edited' }])
  })
  it('is not fooled by a campaign that went out or got another id', () => {
    const a = look([card('x', { klaviyoCampaignId: 'K1', date: today })])
    expect(
      changes(a, [
        card('sent-x', { klaviyoCampaignId: 'K1', date: today, state: 'sent' })
      ]).list
    ).toEqual([])
    expect(
      changes(look([card('a')]), [card('b', { title: 'Campaign a' })]).list
    ).toEqual([])
  })
  it('does not take a new month on the calendar for his work', () => {
    const a = look([])
    expect(a.until).toBe('2027-04-30')
    expect(changes(a, [card('a', { date: '2027-05-03' })]).list).toEqual([])
  })
  it('does not see its own take back on the next visit', () => {
    const a = look([card('a')], [item('i', 'a')])
    // As the database saves it.
    const saved: Look = {
      ...a,
      entries: a.entries.map((e) => ({ ...e, own: null, claims: false }))
    }
    const out = [item('i', 'a', { answer: 'replaced' })]
    expect(changes(saved, [card('a')], out).list).toEqual([])
    // One that could not be taken out is not called his either.
    expect(changes(saved, [card('a')], [item('i', 'a')]).list).toEqual([])
  })
  it('leaves one alone when he only changed the time', () => {
    const { now, list } = changes(
      look([card('a')], [item('i', 'a')]),
      [card('a', { time: '15:00' })],
      [item('i', 'a')]
    )
    expect(list).toMatchObject([{ kind: 'moved', day: '2027-03-08' }])
    expect(giveWay(now, list, rules)).toEqual([])
  })
  it('leaves one alone that he scheduled himself', () => {
    const now = look([card('a')], [item('i', 'a')], null, {
      scheduled: new Set(['a'])
    })
    expect(canGive(now.entries[0]!, today)).toBe(false)
  })
  it('keeps his mark when Autopilot starts again', () => {
    const { now } = changes(
      look([card('a')], [item('i', 'a')]),
      [card('a', { time: '15:00' })],
      [item('i', 'a')]
    )
    const again = look([card('a', { time: '15:00' })], [item('i', 'a')], now, {
      run: 'second'
    })
    expect(again.entries[0]!.his).toBe(true)
  })
  it('does not call an answer about a draft a removal', () => {
    const { now } = changes(look([]), [card('a', { state: 'draft' })])
    for (const answer of ['keep', 'gros'] as const)
      expect(
        changes(
          now,
          [card('a', { state: 'draft' })],
          [item('i', 'a', { source: 'draft', answer })]
        ).list
      ).toEqual([])
  })
  it('ignores the ideas of a plan that come and go', () => {
    const idea = card('strategy-1-0', { state: 'draft' })
    expect(changes(look([]), [idea]).list).toEqual([])
    expect(changes(look([idea]), []).list).toEqual([])
  })
})

describe('its own campaigns give way', () => {
  const after = (
    his: CampaignCard,
    mine: [string, string][],
    more: Partial<typeof rules> = {},
    offer = false
  ) => {
    const cards = mine.map(([id, date]) =>
      card(id, {
        date,
        ...(offer ? { uses: { productIds: [], offerCode: 'X10' } } : {})
      })
    )
    const items = mine.map(([id, day]) => item(`i-${id}`, id, { day }))
    const { now, list } = changes(look(cards, items), [...cards, his], items)
    return giveWay(now, list, { ...rules, ...more })
  }
  it('on the same day, and nowhere else', () => {
    expect(
      after(card('his'), [
        ['a', '2027-03-08'],
        ['b', '2027-03-11']
      ])
    ).toEqual([{ item: 'i-a', reason: 'Same day as your campaign' }])
  })
  it('in a week that is too full: the nearest one', () => {
    expect(
      after(
        card('his'),
        [
          ['a', '2027-03-05'],
          ['b', '2027-03-09']
        ],
        { weekly: 2 }
      ).map((d) => d.item)
    ).toEqual(['i-b'])
  })
  it('counts the emails that were sent before today', () => {
    expect(
      after(card('his', { date: '2027-03-04' }), [['a', '2027-03-03']], {
        weekly: 2,
        sent: ['2027-02-27']
      })
    ).toHaveLength(1)
  })
  it('with an offer too close to his', () => {
    const his = card('his', { uses: { productIds: [], offerCode: 'HIS' } })
    expect(
      after(
        his,
        [
          ['a', '2027-03-11'],
          ['b', '2027-03-20']
        ],
        {},
        true
      )
    ).toEqual([{ item: 'i-a', reason: 'Too close to your offer' }])
  })
  it('never one that goes out tomorrow', () => {
    expect(
      after(card('his', { date: '2027-03-02' }), [['a', '2027-03-02']])
    ).toEqual([])
  })
})
