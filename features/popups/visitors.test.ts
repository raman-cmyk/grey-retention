import { describe, expect, it } from 'vitest'
import { publishPayload } from './build'
import { compileTemplate } from './compile'
import { parseContent, type PopupContent } from './content'
import {
  chatView,
  fromChat,
  fromView,
  greetedAsLive,
  inView,
  visitorContent,
  visitorsOf
} from './visitors'

/** POP-VISIT-301: the chosen popup greets each visitor in its own way. */
const template = compileTemplate({ html: '<h2>Hello</h2>', css: '' }).compiled!
const code = {
  mode: 'code',
  codeId: '00000000-0000-4000-8000-00000000c010',
  code: 'WELCOME10',
  percent: 10
} as const
const twenty = {
  ...code,
  codeId: '00000000-0000-4000-8000-00000000c020',
  code: 'STAY20',
  percent: 20
}
const popup = (over: object = {}): PopupContent => {
  const made = parseContent({
    offer: code,
    values: { heading: 'Get 10% off your first order' },
    ...over
  })
  expect(made.problems).toEqual([])
  return made.content
}
const heading = (c: PopupContent, who: Parameters<typeof visitorContent>[1]) =>
  visitorContent(c, who).values.heading

describe('who the popup greets differently', () => {
  it('is everyone it can tell apart, with the same offer', () => {
    const c = popup()
    expect(visitorsOf(c)).toEqual(['returning', 'bought', 'leaving'])
    expect(heading(c, null)).toBe('Get 10% off your first order')
    expect(heading(c, 'returning')).toBe('Still thinking? 10% off is waiting')
    expect(heading(c, 'leaving')).toBe('Before you go: 10% off')
    // A first-order offer is not promised to a customer.
    expect(heading(c, 'bought')).toBe('Welcome back')
    for (const who of visitorsOf(c))
      expect(visitorContent(c, who).offer).toEqual(code)
  })

  it('says nothing of an offer when there is none', () => {
    const c = popup({ offer: { mode: 'none' } })
    for (const who of visitorsOf(c)) expect(heading(c, who)).not.toMatch(/\d|%/)
  })

  it('leaves out leaving on phones, and everyone when he turns it off', () => {
    expect(visitorsOf(popup({ display: { devices: 'mobile' } }))).toEqual([
      'returning',
      'bought'
    ])
    const same = popup({ visitors: { same: true } })
    expect(visitorsOf(same)).toEqual([])
    expect(publishPayload(template, same, 'Store')).not.toHaveProperty(
      'versions'
    )
  })

  it('keeps a group’s own offer from the plan in its own words', () => {
    const c = popup({
      groups: [{ group: 'leaving', offer: twenty, over: null }]
    })
    expect(heading(c, 'leaving')).toBe('Get 20% off your first order')
    const payload = publishPayload(template, c, 'Store')
    expect(Object.keys(payload.versions!)).toEqual(['returning', 'bought'])
    expect(Object.keys(payload.groups!)).toEqual(['leaving'])
  })
})

describe('what goes live', () => {
  it('is only the look, never a reward or a code', () => {
    const { versions } = publishPayload(template, popup(), 'Store')
    expect(Object.keys(versions!.returning!)).toEqual(['markup', 'styles'])
    expect(versions!.returning!.markup).toContain('Still thinking?')
    expect(JSON.stringify(versions)).not.toContain('WELCOME10')
  })
})

describe('changing one visitor’s words', () => {
  it('changes that headline only, and survives a save', () => {
    const c = popup()
    const seen = inView(c, 'returning')
    expect(inView(c, null)).toBe(c)
    const next = fromView(c, 'returning', {
      ...seen,
      values: { ...seen.values, heading: 'Hello again', body: 'New for all' }
    })
    expect(next.values.heading).toBe(c.values.heading)
    expect(next.values.body).toBe('New for all')
    expect(next.sources.heading).toBe(c.sources.heading)
    const saved = parseContent(JSON.parse(JSON.stringify(next))).content
    expect(heading(saved, 'returning')).toBe('Hello again')
    expect(heading(saved, 'leaving')).toBe('Before you go: 10% off')
  })

  it('does not make GROS’s words his when something else changes', () => {
    const c = popup()
    const seen = inView(c, 'leaving')
    const next = fromView(c, 'leaving', { ...seen, sms: { enabled: true } })
    expect(next.sms.enabled).toBe(true)
    expect(next.visitors).toBeUndefined()
  })

  it('goes back to GROS’s greeting when emptied, and refuses markup', () => {
    const emptied = popup({ visitors: { headings: { bought: ' ' } } })
    expect(emptied.visitors).toBeUndefined()
    expect(
      parseContent({ visitors: { headings: { bought: '<b>Hi</b>' } } }).problems
    ).toHaveLength(1)
  })

  it('Undo gives GROS’s words back, so they follow the offer again', () => {
    const c = popup()
    const seen = chatView(c, 'returning')
    const edited = fromChat(c, 'returning', {
      ...seen,
      values: { ...seen.values, heading: 'Hello again' }
    })
    expect(heading(edited, 'returning')).toBe('Hello again')
    const undone = fromChat(edited, 'returning', seen)
    expect(heading({ ...undone, offer: twenty }, 'returning')).toBe(
      'Still thinking? 20% off is waiting'
    )
  })

  it('shows GROS’s greeting while the field is empty', () => {
    const c = popup()
    const seen = inView(c, 'leaving')
    const empty = fromView(c, 'leaving', {
      ...seen,
      values: { ...seen.values, heading: '' }
    })
    expect(inView(empty, 'leaving').values.heading).toBe('')
    expect(heading(empty, 'leaving')).toBe('Before you go: 10% off')
  })

  it('the chat works with that visitor’s own offer and never moves one', () => {
    const c = popup({
      groups: [{ group: 'leaving', offer: twenty, over: null }]
    })
    const seen = chatView(c, 'leaving')
    expect(seen.offer).toEqual(twenty)
    const next = fromChat(c, 'leaving', {
      ...seen,
      values: { ...seen.values, heading: 'Take 20% off' }
    })
    expect(next.offer).toEqual(c.offer)
    expect(next.groups).toEqual(c.groups)
    expect(heading(next, 'leaving')).toBe('Take 20% off')
  })
})

describe('what GROS publishes by itself', () => {
  it('never starts greeting visitors on a popup that is already live', () => {
    const payload = publishPayload(template, popup(), 'Store')
    expect(greetedAsLive(payload, { markup: '' })).not.toHaveProperty(
      'versions'
    )
    expect(greetedAsLive(payload, payload)).toBe(payload)
  })
})
