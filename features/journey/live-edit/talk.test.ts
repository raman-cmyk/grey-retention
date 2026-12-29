import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import type {
  FlowAction,
  FlowDefinition
} from '@/lib/providers/klaviyo/flow-definitions'
import { asksOf, isStale, placesOf, toPush, withChanges } from './draft'
import { changesFrom, editContext, type EditAnswer } from './talk'

const none = { condition_groups: [] } as never
const email = (id: string, next: string | null): FlowAction => ({
  kind: 'message',
  id,
  channel: 'email',
  status: 'live',
  name: null,
  filters: none,
  subject: `Subject {{ first_name }} ${id}`,
  preview: null,
  body: null,
  templateId: `T${id}`,
  testing: false,
  next
})
const flow: FlowDefinition = {
  id: 'Flw1',
  name: 'Checkout',
  status: 'live',
  triggers: [],
  filters: none,
  entry: 'E1',
  actions: new Map(
    (
      [
        email('E1', 'W1'),
        {
          kind: 'wait',
          id: 'W1',
          hours: 24,
          exact: true,
          backInStock: false,
          next: 'S1'
        },
        {
          ...email('S1', null),
          channel: 'text',
          subject: null,
          body: 'Hi {{ first_name }}, see https://shop.example',
          templateId: null
        }
      ] as FlowAction[]
    ).map((a) => [a.id, a])
  )
}
const open = {
  step: 'E1',
  template: 'TE1',
  html: '<table><tr><td><h1>Ready to ship</h1><p>Hi {{ first_name }}</p><a href="https://shop.example" style="background:#ff0000">Buy</a><a href="{% unsubscribe_link %}">Unsubscribe</a></td></tr></table>',
  edits: []
}
const answer = (over: Partial<EditAnswer>): EditAnswer => ({
  reply: 'Done.',
  steps: [],
  email_label: null,
  email_edits: [],
  rule: null,
  ...over
})
const from = (over: Partial<EditAnswer>, changes: never[] = []) =>
  changesFrom({
    answer: answer(over),
    words: 'please',
    flow,
    changes,
    open
  })

describe('what the AI answers becomes changes that hold', () => {
  it('turns wishes about steps into named changes', () => {
    const { made, problems } = from({
      steps: [
        { step: 'E1', do: 'subject', value: 'Still waiting' },
        { step: 'S1', do: 'off', value: null },
        { step: 'W1', do: 'wait', value: '2880' }
      ]
    })
    expect(problems).toEqual([])
    expect(made.map((c) => [c.place, c.label])).toEqual([
      ['First email', 'Subject: Still waiting'],
      ['Day 1 text', 'Turned off'],
      ['Flow', 'Wait before the Day 1 text: 2 days, was 1 day']
    ])
    // One message of the owner is taken back as one.
    expect(asksOf(made)).toHaveLength(1)
    const next = withChanges(flow, made)
    expect(placesOf(next).get('S1')!.name).toBe('Day 2 text')
    expect(next.actions.get('S1')).toMatchObject({ status: 'draft' })
    expect(flow.actions.get('S1')).toMatchObject({ status: 'live' })
  })

  it('refuses what is not there, does not fit or breaks a tag, and says so', () => {
    const { made, problems } = from({
      steps: [
        { step: 'Nope', do: 'off', value: null },
        { step: 'W1', do: 'off', value: null },
        { step: 'W1', do: 'wait', value: '0' },
        { step: 'E1', do: 'subject', value: 'Hi {{ last_name }}' },
        { step: 'E1', do: 'text', value: 'Hello' },
        { step: 'S1', do: 'text', value: 'Hi, see https://shop.example' }
      ],
      email_edits: [
        { at: 't99', do: 'hide', value: null },
        { at: 't1', do: 'words', value: 'Hi you' },
        { at: 'l1', do: 'hide', value: null },
        { at: 'l0', do: 'link', value: 'javascript:alert(1)' }
      ]
    })
    expect(made).toEqual([])
    expect(problems.length).toBeGreaterThanOrEqual(7)
  })

  it('edits the open email piece by piece and shows the AI the draft', () => {
    const { made } = from({
      email_label: 'Headline: Still waiting',
      email_edits: [
        { at: 't0', do: 'words', value: 'Still waiting' },
        { at: 'l0', do: 'color', value: '#112233' }
      ]
    })
    expect(made).toMatchObject([
      {
        step: 'E1',
        label: 'Headline: Still waiting',
        what: { kind: 'email', template: 'TE1' }
      }
    ])
    const what = made[0]!.what
    if (what.kind !== 'email') throw new Error('no email')
    const seen = editContext(flow, made, 'E1', { ...open, edits: what.edits })
    expect(seen.open_email!.words[0]).toEqual({
      ref: 't0',
      text: 'Still waiting'
    })
    expect(seen.open_email!.links[0]).toMatchObject({ color: '#112233' })
  })

  it('says to open an email when none is open', () => {
    const { made, problems } = changesFrom({
      answer: answer({
        email_edits: [{ at: 't0', do: 'words', value: 'Hi' }]
      }),
      words: 'x',
      flow,
      changes: [],
      open: null
    })
    expect(made).toEqual([])
    expect(problems).toEqual([
      'Open an email on the left to change its design.'
    ])
  })

  it('keeps out a change whose start is gone from Klaviyo', () => {
    const { made } = from({
      steps: [{ step: 'E1', do: 'subject', value: 'New' }]
    })
    const moved = {
      ...flow,
      actions: new Map(flow.actions).set('E1', {
        ...email('E1', 'W1'),
        subject: 'Changed in Klaviyo'
      } as FlowAction)
    }
    expect(isStale(flow, made[0]!)).toBe(false)
    expect(isStale(moved, made[0]!)).toBe(true)
    expect(toPush(flow, made)).toHaveLength(1)
    expect(toPush(moved, made)).toEqual([])
  })
})
