// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  client: vi.fn(),
  history: vi.fn(),
  allowed: vi.fn(),
  originals: vi.fn(),
  calls: [] as { table: string; method: string; args: unknown[] }[],
  rows: {} as Record<string, unknown>,
  failed: ''
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.client }))
vi.mock('@/features/strategy/load', () => ({ storeToday: () => '2026-12-08' }))
vi.mock('@/features/onboarding/history/read', () => ({
  readKlaviyoHistory: mocks.history
}))
vi.mock('@/features/inbox/observer-access', () => ({
  observerAllowed: mocks.allowed
}))
vi.mock('@/features/inbox/original-previews', () => ({
  originalPreviews: mocks.originals
}))
vi.mock('@/features/holidays/key-dates', () => ({
  planningKeyDates: async () => ({
    country: 'US',
    countrySource: 'saved',
    dates: []
  })
}))
import { campaignCalendar, campaignPageData } from './data'
import { emptySend, sessionInput } from './send-session'
import type { ClientRequestContext } from '@/features/auth/domain/types'
const context: ClientRequestContext = {
  kind: 'client',
  userId: 'owner-id',
  tenantId: 'session-tenant',
  tenantRole: 'owner',
  tenantName: 'Fixture studio',
  tenantSlug: 'fixture',
  timezone: 'America/New_York'
}
beforeEach(() => {
  vi.clearAllMocks()
  mocks.calls.length = 0
  mocks.failed = ''
  mocks.rows = {}
  mocks.history.mockResolvedValue(null)
  mocks.allowed.mockImplementation(async (x) => x)
  mocks.originals.mockResolvedValue(new Map())
  mocks.client.mockResolvedValue({
    from: (table: string) => {
      const query: Record<string, unknown> = {}
      for (const method of [
        'select',
        'eq',
        'is',
        'in',
        'gte',
        'like',
        'order',
        'limit',
        'maybeSingle'
      ])
        query[method] = (...args: unknown[]) => {
          mocks.calls.push({ table, method, args })
          return query
        }
      query.then = (resolve: (value: unknown) => unknown) =>
        Promise.resolve({
          data: mocks.rows[table] ?? (table === 'brand_profiles' ? null : []),
          error: mocks.failed === table ? { code: 'unavailable' } : null
        }).then(resolve)
      return query
    }
  })
})
describe('real campaign workspace reads', () => {
  it('puts an unfinished email on its chosen date and makes the submitted job resume that same setup', async () => {
    const request = '00000000-0000-4000-8000-000000000001'
    const build = '00000000-0000-4000-8000-000000000002'
    const input = sessionInput(
      {
        ...emptySend,
        request,
        answers: {
          ...emptySend.answers,
          title: 'Winter education',
          message: 'Teach previous buyers their winter routine.',
          date: '2027-01-12',
          audience: 'PreviousBuyersWithoutRecentOrders',
          offer: null
        }
      },
      '2027-01-12'
    )
    mocks.rows.campaign_setups = [
      {
        id: 'saved-email',
        state: 'draft',
        input,
        timezone: 'America/New_York',
        result: null
      }
    ]
    const unfinished = await campaignPageData(context, '2027-01')
    expect(unfinished.cards).toContainEqual(
      expect.objectContaining({
        id: 'setup-saved-email',
        date: '2027-01-12',
        time: '10:00',
        setupId: 'saved-email',
        title: 'Winter education'
      })
    )
    mocks.rows.campaign_setups = [
      {
        id: 'saved-email',
        state: 'submitted',
        input,
        timezone: 'America/New_York',
        result: {
          jobs: [{ id: build, kind: 'email', index: 0 }],
          plannedSms: 0
        }
      }
    ]
    mocks.rows.email_builds = [
      {
        id: build,
        run_id: 'run',
        slot: 0,
        state: 'build_queued',
        email: null,
        sample_draft: false
      }
    ]
    mocks.rows.strategy_runs = [
      {
        id: 'run',
        plan: {
          slots: [{ date: '2027-01-12', time: '10:00', title: input.title }]
        }
      }
    ]
    const submitted = await campaignPageData(context, '2027-01')
    expect(submitted.cards.find((card) => card.id === build)).toMatchObject({
      setupId: 'saved-email',
      date: '2027-01-12'
    })
    expect(
      submitted.cards.some((card) => card.id === 'setup-saved-email')
    ).toBe(false)
  })
  it('shows the short name of a text email that failed, never its whole brief (CAMP-NAME-001)', async () => {
    const brief =
      'Focus on keeping skincare simple for the new year. Invite readers to start with the basics.'
    const slot = { date: '2026-12-18', time: '10:00', format: 'text' }
    mocks.rows.strategy_runs = [
      {
        id: 'run',
        plan: {
          slots: [
            { ...slot, angle: `New Year routine: ${brief}` },
            { ...slot, title: 'Founder note', angle: `Founder note: ${brief}` }
          ]
        }
      }
    ]
    mocks.rows.email_builds = [0, 1].map((n) => ({
      id: `build-${n}`,
      run_id: 'run',
      slot: n,
      state: 'failed',
      email: null,
      sample_draft: false
    }))
    const { cards } = await campaignPageData(context, '2026-12')
    expect(cards.map((c) => c.title).sort()).toEqual([
      'Founder note',
      'New Year routine'
    ])
    // The window still tells what it is about.
    expect(cards.every((c) => c.brief?.endsWith(brief))).toBe(true)

    mocks.rows.email_builds = []
    const planned = await campaignPageData(context, '2026-12')
    expect(planned.cards.map((c) => c.title).sort()).toEqual([
      'Founder note',
      'New Year routine'
    ])
  })
  it('restores proposed dates and SMS copy from durable work without declaring them scheduled', async () => {
    mocks.rows.gros_work_items = [
      {
        id: 'work',
        conversation_id: 'chat',
        status: 'draft',
        proposal: {
          kind: 'campaign',
          title: 'Launch reminder',
          summary: 'One message',
          content:
            'Format: SMS\nPlanned date: 2026-12-18\nYour launch reminder.',
          steps: []
        }
      }
    ]
    mocks.rows.chat_messages = [
      {
        id: 'message',
        conversation_id: 'chat',
        // From before Approve plan: still on the calendar.
        created_at: '2026-12-30T10:00:00Z',
        body: JSON.stringify({
          format: 'gros-answer-v1',
          source: 'Brand',
          blocks: [{ type: 'text', text: 'A plan' }],
          campaignUi: {
            type: 'plan',
            title: 'December',
            campaigns: [
              {
                date: '2026-12-20',
                title: 'Founder letter',
                channel: 'email_text',
                goal: 'Tell our story',
                reference: null
              }
            ]
          }
        })
      }
    ]
    const result = await campaignPageData(context, '2026-12')
    expect(result.cards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'work',
          channel: 'sms',
          state: 'draft',
          text: 'Your launch reminder.'
        }),
        expect.objectContaining({
          title: 'Founder letter',
          date: '2026-12-20',
          state: 'draft'
        })
      ])
    )
    for (const table of [
      'email_builds',
      'strategy_runs',
      'campaigns',
      'gros_work_items',
      'brand_profiles',
      'competitor_subscriptions',
      'chat_messages'
    ])
      expect(mocks.calls).toContainEqual({
        table,
        method: 'eq',
        args: ['tenant_id', 'session-tenant']
      })
    expect(mocks.calls).toContainEqual({
      table: 'gros_work_items',
      method: 'eq',
      args: ['actor_id', 'owner-id']
    })
  })
  it('gives Ask GROS several months at once, without other people’s private chats', async () => {
    const db = await mocks.client()
    const sent = (id: string, sentAt: string) => ({
      id,
      campaignId: id,
      name: id,
      subject: id,
      preview: null,
      sentAt,
      strategy: 'static',
      revenue: null,
      orders: null,
      recipients: null,
      openRate: null,
      clickRate: null
    })
    mocks.history.mockResolvedValue({
      live: true,
      readAt: '2026-12-28T00:00:00Z',
      history: {
        currency: 'USD',
        parts: {},
        audiences: [],
        scheduled: [],
        sent: [
          sent('November', '2026-11-20T15:00:00Z'),
          sent('December', '2026-12-05T15:00:00Z'),
          sent('October', '2026-10-05T15:00:00Z')
        ]
      }
    })
    const { view, klaviyoRead } = await campaignCalendar(
      db,
      context,
      ['2026-11', '2026-12'],
      { worker: true }
    )
    expect(klaviyoRead).toBe(true)
    expect(view.cards.map((c) => c.title)).toEqual(['November', 'December'])
    // The worker has no row rules: a chat of someone else must stay unread.
    expect(mocks.calls.some((c) => c.table === 'chat_messages')).toBe(false)
    for (const table of [
      'gros_work_items',
      'reference_campaigns',
      'campaign_setups',
      'campaign_sms_drafts',
      'build_delivery_jobs'
    ])
      expect(mocks.calls, table).toContainEqual({
        table,
        method: 'eq',
        args: ['actor_id', 'owner-id']
      })
    for (const table of new Set(mocks.calls.map((c) => c.table)))
      expect(mocks.calls, table).toContainEqual({
        table,
        method: 'eq',
        args: ['tenant_id', 'session-tenant']
      })
  })
  it('reads no one’s own unfinished work for a chat others can see', async () => {
    mocks.calls.length = 0
    const { view } = await campaignCalendar(
      await mocks.client(),
      context,
      ['2026-12'],
      { worker: true, privateWork: false }
    )
    const read = new Set(mocks.calls.map((c) => c.table))
    for (const table of [
      'chat_messages',
      'gros_work_items',
      'reference_campaigns',
      'campaign_setups',
      'campaign_sms_drafts'
    ])
      expect(read.has(table), table).toBe(false)
    // Whether a workspace email is scheduled stays known.
    expect(read.has('build_delivery_jobs')).toBe(true)
    expect(view.error).toBeNull()
  })
  it('uses only live cached Klaviyo schedules and never treats samples as real schedules', async () => {
    const history = {
      live: false,
      history: {
        parts: {},
        scheduled: [
          {
            id: 'external-message',
            campaignId: 'external-campaign',
            name: 'G | January launch',
            subject: 'Upcoming launch',
            sendAt: '2026-12-20T15:00:00Z'
          }
        ]
      }
    }
    mocks.history.mockResolvedValue(history)
    expect((await campaignPageData(context, '2026-12')).cards).toHaveLength(0)
    mocks.history.mockResolvedValue({ ...history, live: true })
    expect((await campaignPageData(context, '2026-12')).cards).toContainEqual(
      expect.objectContaining({
        title: 'G | January launch',
        subject: 'Upcoming launch',
        state: 'scheduled',
        date: '2026-12-20',
        time: '10:00',
        href: 'https://www.klaviyo.com/campaign/external-campaign/wizard'
      })
    )
  })
  it('shows the selected month’s confirmed sends and ignores stale schedules for those campaigns', async () => {
    const sent = {
      id: 'sent-one',
      campaignId: 'Campaign01',
      name: 'Holiday launch',
      subject: 'Winter is here',
      preview: 'A new collection',
      sentAt: '2027-01-01T01:00:00Z',
      strategy: 'static',
      revenue: 1284,
      orders: 19,
      recipients: 4120,
      openRate: 0.412,
      clickRate: null
    }
    mocks.history.mockResolvedValue({
      live: true,
      readAt: '2027-01-02T13:00:00Z',
      history: {
        currency: 'USD',
        parts: {},
        audiences: [],
        sent: [
          sent,
          {
            ...sent,
            id: 'sent-two',
            campaignId: 'Campaign02',
            sentAt: '2027-01-02T15:00:00Z'
          }
        ],
        scheduled: [
          {
            id: 'old',
            campaignId: 'Campaign01',
            sendAt: '2026-12-31T21:00:00Z'
          }
        ]
      }
    })
    expect((await campaignPageData(context, '2026-12')).cards).toEqual([
      expect.objectContaining({
        title: 'Holiday launch',
        state: 'sent',
        date: '2026-12-31',
        time: '20:00',
        results: expect.objectContaining({ revenue: 1284, clickRate: null })
      })
    ])
  })
  it('loads reference images only for the modal, after follow and observer selection checks', async () => {
    mocks.rows.competitor_subscriptions = [{ capture_id: 'followed-capture' }]
    mocks.rows.competitor_emails = [
      {
        id: 'reference',
        inbox_message_id: 'inbox',
        synthetic: false,
        subject: 'Reference',
        safe_html: '<p>Layout</p>'
      }
    ]
    await campaignPageData(context, '2026-12')
    expect(mocks.calls.some((c) => c.table === 'competitor_emails')).toBe(false)
    mocks.originals.mockResolvedValue(
      new Map([['inbox', { html: '<p>Authorized original</p>' }]])
    )
    const result = await campaignPageData(context, '2026-12', true)
    expect(mocks.calls).toContainEqual({
      table: 'competitor_emails',
      method: 'in',
      args: ['capture_id', ['followed-capture']]
    })
    expect(mocks.allowed).toHaveBeenLastCalledWith(mocks.rows.competitor_emails)
    expect(result.references[0]?.html).toBe('<p>Authorized original</p>')
  })
  it('surfaces unavailable data without substituting a sample store', async () => {
    mocks.failed = 'email_builds'
    const result = await campaignPageData(context, '2026-12')
    expect(result.error).toContain('could not be read')
    expect(result.cards).toHaveLength(0)
  })
  it('keeps hidden followed brands out of the design picker', async () => {
    mocks.rows.competitor_subscriptions = [{ capture_id: 'hidden-capture' }]
    mocks.rows.competitor_hidden = [{ capture_id: 'hidden-capture' }]
    expect(
      (await campaignPageData(context, '2026-12', true)).references
    ).toEqual([])
    expect(mocks.calls.some((c) => c.table === 'competitor_emails')).toBe(false)
  })
})
