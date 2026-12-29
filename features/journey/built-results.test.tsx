import { Writable } from 'node:stream'
import { screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { renderToPipeableStream } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { klaviyoClient } from '@/lib/providers/klaviyo/client'
import {
  readFlowDefinition,
  type FlowDefinition
} from '@/lib/providers/klaviyo/flow-definitions'
import {
  flowTextBody,
  journeyFlowBody,
  journeyFlowName
} from '@/lib/providers/klaviyo/journey-flow'

vi.mock('server-only', () => ({}))
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useSearchParams: () => new URLSearchParams('email=2'),
  useRouter: () => ({ refresh: () => {} })
}))
vi.mock('./actions', () => ({
  deleteBuiltFlow: vi.fn(),
  removeGoneFlow: vi.fn(),
  saveBuiltFlow: vi.fn(),
  turnBuiltFlow: vi.fn()
}))
vi.mock('./change-panel', () => ({ ChangePanel: () => null }))

import type { BuiltEmail, BuiltFlow } from './built'
import { BuiltFlowScreen, flowWithResults } from './built-screen'
import { sameMessages } from './flow-results'
import { builtHref } from './message-link'
import type { FlowResults } from './read'

const flowId = '00000000-0000-4000-8000-000000000901'
const message = (over: Partial<BuiltEmail>): BuiltEmail => ({
  position: 1,
  waitHours: 1,
  job: `job-${over.position}`,
  state: 'ready',
  title: 'Title',
  subject: 'Subject',
  preview: null,
  problem: null,
  html: null,
  ...over
})
/** An email, a text and an email the owner added, so numbers have a gap. */
const emails = [
  message({ position: 1, waitHours: 1, subject: 'Still thinking?' }),
  message({ position: 2, waitHours: 4, channel: 'text', text: 'Your cart' }),
  message({ position: 5, waitHours: 24, subject: 'Questions?' })
]
const built: BuiltFlow = {
  id: flowId,
  kind: 'cart',
  name: 'Left a cart',
  texts: true,
  emails,
  ready: 3,
  save: {
    state: 'saved',
    klaviyoFlow: 'FlwNew',
    note: '',
    held: true,
    sending: 'live',
    asked: null,
    list: null
  }
} as BuiltFlow

type Step = {
  id: string
  type: string
  links: Record<string, string | null>
  data: { message?: Record<string, unknown> } & Record<string, unknown>
}
/** What GROS asks Klaviyo to make, as Klaviyo gives it back. */
async function inKlaviyo(change: (steps: Step[]) => void = () => {}) {
  const body = journeyFlowBody({
    name: journeyFlowName('Left a cart', flowId),
    start: { type: 'metric', id: 'MtrCart' },
    stopMetricIds: ['MtrChk'],
    reentryDays: 30,
    smartSending: true,
    fromEmail: 'hello@shop.example.com',
    fromLabel: 'Sample Store',
    emails: [1, 24].map((afterHours, i) => ({
      afterHours,
      templateId: `Tpl${i}`,
      subject: 'Subject',
      preview: ''
    })),
    texts: [
      { afterHours: 4, body: flowTextBody('Your cart', 'https://x.example/c') }
    ]
  })
  const made = JSON.parse(
    JSON.stringify(body.data.attributes).replaceAll('"temporary_id"', '"id"')
  )
  const steps = made.definition.actions as Step[]
  for (const s of steps) if (s.data?.message) s.data.message.id = `M-${s.id}`
  change(steps)
  const client = klaviyoClient(`pk_${'0'.repeat(34)}`, {
    maxWaits: 0,
    transport: async () => ({
      status: 200,
      headers: {},
      body: JSON.stringify({
        data: {
          type: 'flow',
          id: 'FlwNew',
          attributes: { ...made, status: 'live', archived: false }
        }
      })
    })
  })
  return readFlowDefinition(client, 'FlwNew')
}
const step = (steps: Step[], id: string) => steps.find((s) => s.id === id)!

const did = (sent: number, clicked: number, sales: number) => ({
  sent,
  delivered: sent,
  clicked,
  sales
})
const ready: FlowResults = {
  state: 'ready',
  total: did(600, 60, 900),
  messages: new Map([
    ['M-gros-email-1', did(300, 30, 500)],
    ['M-gros-text-1', did(200, 20, 300)],
    ['M-gros-email-2', did(100, 10, 100)]
  ]),
  currency: 'USD',
  updating: false,
  at: null
}
/** The page as the server sends it, once every number is in. */
const served = (page: ReactNode) =>
  new Promise<string>((done, fail) => {
    let html = ''
    const stream = renderToPipeableStream(page, {
      onError: fail,
      onAllReady: () =>
        stream.pipe(
          new Writable({
            write(chunk, _encoding, next) {
              html += String(chunk)
              next()
            },
            final(next) {
              done(html)
              next()
            }
          })
        )
    })
  })
const show = async (
  flow: FlowDefinition | null,
  read: FlowResults = ready,
  range: 7 | 30 = 7
) => {
  document.body.innerHTML = await served(
    <BuiltFlowScreen
      flow={built}
      asked="2"
      version={undefined}
      owner
      store={{ name: 'Store', site: null }}
      klaviyo={{ status: 'live', archived: false }}
      changes={[]}
      request="00000000-0000-4000-8000-0000000000aa"
      results={{
        range,
        read: Promise.resolve(read),
        flow: Promise.resolve(flow)
      }}
    />
  )
}
const steps = () => within(screen.getByRole('list', { name: 'Sequence' }))
const card = () => within(screen.getByRole('region', { name: 'Flow results' }))

describe('what the messages of a flow GROS built did (FLOW-124)', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('finds each message in the flow GROS saved', async () => {
    expect(
      sameMessages(await inKlaviyo(), emails)?.map((m) => m.messageId)
    ).toEqual(['M-gros-email-1', 'M-gros-text-1', 'M-gros-email-2'])
  })

  it.each([
    [
      'one was taken out',
      (s: Step[]) => {
        step(s, 'gros-text-1').links.next = null
        s.splice(s.indexOf(step(s, 'gros-email-2')), 1)
      }
    ],
    [
      'two changed places',
      (s: Step[]) => {
        step(s, 'gros-email-1').data.message!.name = 'Email 2'
        step(s, 'gros-email-2').data.message!.name = 'Email 1'
      }
    ],
    [
      'one is another message now',
      (s: Step[]) => {
        step(s, 'gros-email-2').data.message!.name = 'Summer sale'
      }
    ],
    [
      'one has no name',
      (s: Step[]) => {
        delete step(s, 'gros-email-2').data.message!.name
      }
    ]
  ])('never gives a number to the wrong message: %s', async (_why, change) => {
    const flow = await inKlaviyo(change)
    expect(sameMessages(flow, emails)).toBeNull()
    await show(flow)
    expect(steps().queryByText(/sent/)).toBeNull()
    // The whole flow's numbers still hold, and the way to each one.
    expect(card().getByText('600')).toBeVisible()
    expect(
      card().getByRole('link', { name: 'See each message' })
    ).toHaveAttribute('href', '/journey/FlwNew?days=7')
  })

  it('shows the flow’s numbers and each message’s, and keeps the days', async () => {
    await show(await inKlaviyo())
    expect(card().getByText('600')).toBeVisible()
    expect(card().queryByText(/changed in Klaviyo/)).toBeNull()
    expect(steps().getByText('300 sent · 10% clicked · $500')).toBeVisible()
    expect(steps().getByText('200 sent · 10% clicked · $300')).toBeVisible()
    const link = steps().getAllByRole('link')[2]!
    expect(link).toHaveAttribute('href', builtHref(flowId, 5, undefined, 7))
    expect(link).toHaveAccessibleDescription('100 sent · 10% clicked · $100')
    // Another range keeps the open message.
    expect(card().getByRole('link', { name: '90 days' })).toHaveAttribute(
      'href',
      `/journey/built/${flowId}?email=2&days=90`
    )
  })

  it('asks only for a flow that is on, or set to manual', () => {
    const of = (status: 'live' | 'manual' | 'draft' | 'other') =>
      flowWithResults(built, { status, archived: false })
    expect([of('live'), of('manual')]).toEqual(['FlwNew', 'FlwNew'])
    expect([of('draft'), of('other')]).toEqual([null, null])
    expect(
      flowWithResults(built, { status: 'live', archived: true })
    ).toBeNull()
    expect(flowWithResults(built, 'gone')).toBeNull()
    expect(flowWithResults(built, null)).toBeNull()
    expect(
      flowWithResults(
        { ...built, save: null },
        { status: 'live', archived: false }
      )
    ).toBeNull()
  })

  it('says why there are none, and shows no line without the flow', async () => {
    await show(await inKlaviyo(), {
      state: 'none',
      note: 'No numbers right now.',
      updating: false,
      at: null
    })
    expect(card().getByText('No numbers right now.')).toBeVisible()
    expect(steps().queryByText(/sent/)).toBeNull()
  })

  it('shows the total alone when Klaviyo did not give the flow', async () => {
    await show(null)
    expect(card().getByText('600')).toBeVisible()
    expect(card().queryByText(/changed in Klaviyo/)).toBeNull()
    expect(steps().queryByText(/sent/)).toBeNull()
  })
})
