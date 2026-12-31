import { describe, expect, it } from 'vitest'
import { finalAnswer } from '@/features/gros/agent'
import { emptyCheckpoint } from '@/features/gros/agent-contract'
import { packQuestion } from '@/features/gros/message-context'
import { openingContext } from './creation'
import { calendarPlans, isMonthChat, newestPlans } from './plan-approval'

const owners = new Set(['owner'])

const campaign = (title: string, date = '2027-02-04') => ({
  title,
  date,
  channel: 'email_design' as const,
  goal: 'Sell the balm',
  reference: null
})
const message = (
  id: string,
  chat: string,
  campaigns: ReturnType<typeof campaign>[],
  extra: object = {},
  source = 'gros_agent',
  actor_id = 'owner'
) => ({
  id,
  actor_id,
  created_at: '2026-12-30T10:00:00Z',
  conversation_id: chat,
  evidence: { source },
  body: JSON.stringify({
    format: 'gros-answer-v1',
    blocks: [{ type: 'text', text: 'A plan' }],
    source: 'Brand',
    campaignUi: { type: 'plan', title: 'February', campaigns },
    ...extra
  })
})
const approved = (
  id: string,
  chat: string,
  campaigns: ReturnType<typeof campaign>[],
  month: string | null = '2027-02'
) => message(id, chat, campaigns, { approved: { month } }, 'workspace_read')
const titles = (messages: Parameters<typeof calendarPlans>[0]) =>
  calendarPlans(messages, owners).plans.flatMap((p) =>
    p.campaigns.map((c) => c.campaign.title)
  )

describe('a plan waits for the owner', () => {
  it('keeps a new plan of GROS off the calendar and says that it waits', () => {
    const answer = finalAnswer(
      {
        message: 'Here is February.',
        tools: [],
        followUps: [],
        draft: null,
        campaignUi: {
          type: 'plan',
          title: 'February',
          campaigns: [campaign('Balm')]
        }
      },
      emptyCheckpoint()
    )
    const found = calendarPlans(
      [
        {
          id: 'm',
          conversation_id: 'a',
          body: JSON.stringify(answer),
          evidence: { source: 'gros_agent' }
        }
      ],
      owners
    )
    expect(found.plans).toEqual([])
    expect(found.waiting).toEqual([{ chat: 'a', count: 1, month: '2027-02' }])
  })
  it('never takes an approval from GROS’s own answer', () => {
    expect(
      titles([
        message('m', 'a', [campaign('Balm')], {
          proposed: true,
          approved: { month: '2027-02' }
        })
      ])
    ).toEqual([])
  })
  it('keeps the approved plan while a change to it waits', () => {
    const found = [
      message('new', 'a', [campaign('Changed')], { proposed: true }),
      approved('old', 'a', [campaign('Balm')])
    ]
    expect(titles(found)).toEqual(['Balm'])
    expect(calendarPlans(found, owners).waiting).toHaveLength(1)
  })
  it('replaces older plans of the approved month only', () => {
    expect(
      titles([
        approved('new', 'b', [campaign('New')]),
        message('older', 'a', [
          campaign('Old February'),
          campaign('Old March', '2027-03-02')
        ])
      ])
    ).toEqual(['New', 'Old March'])
  })
  it('adds a plan that is not of a whole month beside the others', () => {
    expect(
      titles([
        approved('new', 'b', [campaign('New')], null),
        message('older', 'a', [campaign('Old')])
      ])
    ).toEqual(['New', 'Old'])
  })
  it('never takes a member’s message as an approval', () => {
    const forged = message(
      'm',
      'a',
      [campaign('Forged')],
      { approved: { month: '2027-02' } },
      'workspace_read',
      'member'
    )
    expect(titles([forged, approved('old', 'b', [campaign('Balm')])])).toEqual([
      'Balm'
    ])
  })
  it('keeps an approved February when March is approved in the same chat', () => {
    expect(
      titles([
        approved('m', 'a', [campaign('March', '2027-03-02')], '2027-03'),
        approved('f', 'a', [campaign('February')]),
        approved('f0', 'a', [campaign('First try')])
      ])
    ).toEqual(['March', 'February'])
  })
  it('stops asking about an older try of an approved month', () => {
    expect(
      calendarPlans(
        [
          approved('new', 'b', [campaign('New')]),
          message('try', 'a', [campaign('Try')], { proposed: true })
        ],
        owners
      ).waiting
    ).toEqual([])
  })
  it('knows a chat of Plan my month, and the newest plan per month', () => {
    const month = openingContext({ mode: 'month', date: '2027-02-01' })
    expect(isMonthChat([packQuestion('Plan it', month)])).toBe(true)
    expect(isMonthChat(['Help me plan campaigns for 2027-02'])).toBe(false)
    expect([
      ...newestPlans([
        message('1', 'a', [campaign('One')]),
        message('2', 'a', [campaign('Two')]),
        message('3', 'a', [campaign('Three', '2027-03-01')])
      ])
    ]).toEqual(['2', '3'])
  })
  it('names a month with several old plans and takes none away itself', () => {
    const old = [
      message('3', 'c', [campaign('Newest February')]),
      message('2', 'b', [campaign('Older February')]),
      message('1', 'launch', [campaign('Launch day')])
    ]
    const chats = new Set(['b', 'c'])
    const before = calendarPlans(old, owners, chats)
    expect(before.plans.map((p) => p.chat)).toEqual(['c', 'b', 'launch'])
    expect(before.stacked).toMatchObject([{ month: '2027-02', chat: 'c' }])
    // The owner keeps the newest: the others go, only in February.
    const after = calendarPlans(
      [
        approved('4', 'c', [campaign('Newest February')]),
        ...old,
        message('0', 'd', [campaign('March idea', '2027-03-04')])
      ],
      owners,
      chats
    )
    expect(
      after.plans.flatMap((p) => p.campaigns.map((c) => c.campaign.title))
    ).toEqual(['Newest February', 'March idea'])
    expect(after.stacked).toEqual([])
  })
  it('lets a new plan without a mark wait', () => {
    const late = {
      ...message('m', 'a', [campaign('Late')]),
      created_at: '2027-01-02T00:00:00Z'
    }
    const { plans, waiting } = calendarPlans([late], owners)
    expect(plans).toEqual([])
    expect(waiting).toHaveLength(1)
  })
  it('never brings back an email he moved to another month and back', () => {
    const rest = campaign('Balm', '2027-02-05')
    const more = campaign('Soap', '2027-02-06')
    expect(
      titles([
        approved('3', 'a', [rest, more, campaign('Last day', '2027-02-27')]),
        approved('2', 'a', [rest, more, campaign('Last day', '2027-03-02')]),
        approved('1', 'a', [rest, more, campaign('Last day', '2027-02-27')])
      ])
    ).toEqual(['Balm', 'Soap', 'Last day'])
  })
})
