import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() })
}))
vi.mock('@/features/campaign-workspace/design-search', () => ({
  searchCampaignDesigns: vi.fn().mockResolvedValue({ items: [], error: null })
}))
const mocks = vi.hoisted(() => ({
  klaviyoData: vi.fn(),
  env: { ADAPTER_MODE: 'fake' as 'fake' | 'real' },
  db: null as unknown
}))
vi.mock('@/features/klaviyo/data/reader', () => ({
  klaviyoData: mocks.klaviyoData
}))
vi.mock('@/lib/env/server', () => ({
  getServerEnvironment: () => mocks.env
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => mocks.db
}))

import AudiencesError from '@/app/(gros)/audiences/error'
import AudiencesLoading from '@/app/(gros)/audiences/loading'
import { buildInsights } from './insights'
import { sampleCustomerData } from './insights-sample'
import {
  audiencesReadModel,
  liveView,
  sampleView,
  type AudiencesView
} from './read-model'
import { AudiencesScreen, audienceTab } from './screen'

afterEach(cleanup)
beforeEach(() => {
  mocks.db = null
})
const now = new Date('2026-12-07T15:00:00Z')
const context = {
  tenantId: '00000000-0000-4000-8000-000000000101',
  timezone: 'UTC',
  tenantRole: 'owner'
} as never

const live = (): AudiencesView => ({
  state: 'ready',
  sample: false,
  insights: buildInsights(sampleCustomerData(now.getTime()))!,
  refreshing: false
})

/** A fake member client answering the connection and the stored read. */
function memberDb(
  connection: Record<string, unknown> | null,
  row: Record<string, unknown> | null
) {
  return {
    from: (table: string) => {
      const answer = {
        data: table === 'workspace_connections' ? connection : row,
        error: null
      }
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => answer
      }
      return chain
    }
  }
}

describe('Audiences read model (AUD-INSIGHTS-001)', () => {
  it('shows labelled sample insights for local fake adapters without a database', async () => {
    mocks.env.ADAPTER_MODE = 'fake'
    mocks.klaviyoData.mockResolvedValue({ state: 'sample', snapshot: {} })
    const view = await audiencesReadModel(context, now)
    expect(view).toMatchObject({ state: 'ready', sample: true })
  })

  it('reads the stored read of a live workspace, and says when the first read is under way', async () => {
    mocks.env.ADAPTER_MODE = 'real'
    const stored = buildInsights(sampleCustomerData(now.getTime()))
    mocks.db = memberDb(
      { mode: 'live', status: 'connected' },
      { insights: stored, reading_since: null, failure: null }
    )
    expect(
      await audiencesReadModel(context, now, { KLAVIYO_MODE: 'live' } as never)
    ).toMatchObject({ state: 'ready', sample: false, refreshing: false })
    mocks.db = memberDb({ mode: 'live', status: 'connected' }, null)
    expect(
      await audiencesReadModel(context, now, { KLAVIYO_MODE: 'live' } as never)
    ).toEqual({ state: 'reading' })
    // The owner's switch off: never a sample shown as his own data.
    expect(
      await audiencesReadModel(context, now, {
        KLAVIYO_MODE: 'sample'
      } as never)
    ).toMatchObject({ state: 'unavailable', retry: false })
  })

  it('honours a live connection with fake global adapters and no audience snapshot', async () => {
    mocks.env.ADAPTER_MODE = 'fake'
    mocks.db = memberDb({ mode: 'live', status: 'connected' }, null)
    mocks.klaviyoData.mockClear()
    const view = await audiencesReadModel(context, now, {
      KLAVIYO_MODE: 'live'
    } as never)
    expect(view).toEqual({ state: 'reading' })
    expect(mocks.klaviyoData).not.toHaveBeenCalled()
    render(<AudiencesScreen view={view} owner tab="segments" now={now} />)
    expect(screen.getByText('From your Klaviyo account')).toBeVisible()
    expect(screen.queryByText(/Sample data/)).toBeNull()
    expect(screen.queryByRole('link', { name: /Connect/ })).toBeNull()
  })

  it('keeps a generic connection error separate from revoked credentials', async () => {
    mocks.env.ADAPTER_MODE = 'fake'
    mocks.db = memberDb({ mode: 'live', status: 'error' }, null)
    expect(await audiencesReadModel(context, now)).toMatchObject({
      state: 'unavailable',
      retry: true
    })
  })

  it('does not replace an unreadable live snapshot with sample audiences', async () => {
    mocks.env.ADAPTER_MODE = 'fake'
    mocks.db = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({ error: { code: '503' } })
            })
          })
        })
      })
    }
    expect(await audiencesReadModel(context, now)).toMatchObject({
      state: 'unavailable',
      retry: true
    })
  })

  it('tells not connected, a key that stopped working and a sample connection apart', async () => {
    mocks.env.ADAPTER_MODE = 'real'
    mocks.db = memberDb(null, null)
    expect(await audiencesReadModel(context, now)).toEqual({
      state: 'not_connected'
    })
    mocks.db = memberDb({ mode: 'live', status: 'expired' }, null)
    expect(await audiencesReadModel(context, now)).toEqual({
      state: 'reconnect'
    })
    mocks.db = memberDb({ mode: 'fixture', status: 'connected' }, null)
    expect(await audiencesReadModel(context, now)).toMatchObject({
      state: 'ready',
      sample: true
    })
  })

  it('maps a failed read to what the owner can do', () => {
    expect(
      liveView({ insights: null, reading_since: null, failure: 'bad_key' }, now)
    ).toEqual({ state: 'reconnect' })
    expect(
      liveView(
        { insights: null, reading_since: null, failure: 'missing_scope' },
        now
      )
    ).toMatchObject({ state: 'unavailable', retry: false })
    // A read under way after a failure: wait for it.
    expect(
      liveView(
        {
          insights: null,
          reading_since: new Date(now.getTime() - 60_000).toISOString(),
          failure: 'unavailable'
        },
        now
      )
    ).toEqual({ state: 'reading' })
    // A read that never finished: try again, never "reading" for ever.
    expect(
      liveView(
        {
          insights: null,
          reading_since: new Date(now.getTime() - 10 * 60_000).toISOString(),
          failure: null
        },
        now
      )
    ).toMatchObject({ state: 'unavailable', retry: true })
    // Older numbers stay, with why the newest read failed.
    expect(
      liveView(
        {
          insights: buildInsights(sampleCustomerData(now.getTime())),
          reading_since: null,
          failure: 'missing_scope'
        },
        now
      )
    ).toMatchObject({
      state: 'ready',
      stale: expect.stringContaining('Klaviyo key')
    })
    // A stored read in a shape this version does not know is not shown.
    expect(
      liveView({ insights: { v: 2 }, reading_since: null, failure: null }, now)
    ).toEqual({ state: 'reading' })
  })
})

describe('Audiences screen (AUD-INSIGHTS-001)', () => {
  it('shows the customers: the five numbers, the step-up, groups, cohorts and products', () => {
    render(<AudiencesScreen view={live()} owner now={now} />)
    for (const label of [
      'Customers',
      'Lifetime value',
      'Repeat rate',
      'Average order',
      'Time to 2nd order'
    ])
      expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    for (const title of [
      'Your customers',
      'When they come back',
      'Customer groups',
      'Back for a second order, by month of first order',
      'First product, and who comes back',
      'Orders per customer'
    ])
      expect(screen.getByRole('heading', { name: title })).toBeVisible()
    expect(screen.getByText('Champions')).toBeVisible()
    expect(screen.getByText(/Read from Klaviyo/)).toBeVisible()
    expect(screen.queryByText(/Sample data/)).toBeNull()
  })

  it('labels sample numbers as sample data', () => {
    render(<AudiencesScreen view={sampleView(now)} owner now={now} />)
    expect(screen.getByText(/Sample data, made up/)).toBeVisible()
  })

  it('offers campaign actions and hides rules until requested', async () => {
    render(<AudiencesScreen view={live()} owner tab="segments" now={now} />)
    expect(
      screen.getByRole('region', { name: 'Campaign audiences' })
    ).toBeVisible()
    expect(
      screen.getByRole('heading', { name: 'Due for a second order' })
    ).toBeVisible()
    expect(
      screen.getByRole('link', {
        name: 'Create campaign for Due for a second order'
      })
    ).toHaveAttribute('href', '/plan?mode=single&audience=idea%3Adue_second')
    expect(
      screen.getByRole('button', {
        name: 'Find campaign for Due for a second order'
      })
    ).toBeVisible()
    expect(screen.getByRole('link', { name: 'Segments' })).toHaveAttribute(
      'aria-current',
      'page'
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Saved audiences' })
    )
    expect(screen.getByText('Newsletter')).toBeVisible()
  })

  it('opens list cleanup directly when requested from Home', () => {
    render(
      <AudiencesScreen
        view={sampleView(now)}
        owner
        tab="segments"
        openCleanup
        now={now}
      />
    )
    expect(
      screen.getByRole('button', { name: 'List cleanup' })
    ).toHaveAttribute('aria-pressed', 'true')
    expect(
      screen.getByRole('heading', { name: 'Review for suppression' })
    ).toBeVisible()
  })

  it('opens the tab the address names, Customers for anything else', () => {
    expect(audienceTab('segments')).toBe('segments')
    expect(audienceTab(['segments'])).toBe('segments')
    expect(audienceTab('other')).toBe('customers')
    expect(audienceTab(undefined)).toBe('customers')
  })

  it('says when a store has no orders, and still shows its segments', async () => {
    const view: AudiencesView = {
      state: 'ready',
      sample: false,
      refreshing: false,
      insights: {
        v: 1,
        empty: true,
        readAt: now.toISOString(),
        segments: [
          {
            id: 'S1',
            name: 'Everyone',
            people: 40,
            active: true,
            starred: false
          }
        ],
        lists: []
      }
    }
    render(<AudiencesScreen view={view} owner now={now} />)
    expect(
      screen.getByRole('heading', { name: 'No orders in Klaviyo yet' })
    ).toBeVisible()
    cleanup()
    render(<AudiencesScreen view={view} owner tab="segments" now={now} />)
    await userEvent.click(
      screen.getByRole('button', { name: 'Saved audiences' })
    )
    expect(screen.getByText('Everyone')).toBeVisible()
    expect(screen.getByText('No lists in Klaviyo yet.')).toBeVisible()
  })

  it('says the first read is under way, with Refresh', () => {
    render(<AudiencesScreen view={{ state: 'reading' }} owner now={now} />)
    expect(
      screen.getByRole('heading', { name: 'Reading your customers' })
    ).toBeVisible()
    expect(screen.getByText(/Nothing is changed in Klaviyo/)).toBeVisible()
    expect(screen.getByRole('link', { name: 'Refresh' })).toHaveAttribute(
      'href',
      '/audiences'
    )
  })

  it('sends the owner to connect Klaviyo; staff are told who does it', () => {
    render(
      <AudiencesScreen view={{ state: 'not_connected' }} owner now={now} />
    )
    expect(
      screen.getByRole('link', { name: 'Connect Klaviyo' })
    ).toHaveAttribute('href', '/settings#klaviyo')
    cleanup()
    render(
      <AudiencesScreen
        view={{ state: 'not_connected' }}
        owner={false}
        now={now}
      />
    )
    expect(screen.getByText(/The store’s owner connects Klaviyo/)).toBeVisible()
  })

  it('says why the audiences could not be read, with Try again when it helps', () => {
    render(
      <AudiencesScreen
        view={{ state: 'unavailable', reason: 'Klaviyo is slow.', retry: true }}
        owner
        now={now}
      />
    )
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute(
      'href',
      '/audiences'
    )
  })
})

describe('Audiences states (UI-AUDb)', () => {
  it('opens on the loading page: the bar with Audiences current, its words, busy, and no main', () => {
    const { container } = render(<AudiencesLoading />)
    expect(
      within(screen.getByRole('navigation', { name: 'Main' })).getByRole(
        'link',
        { name: 'Audiences' }
      )
    ).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('Opening Audiences')).toHaveAttribute(
      'aria-live',
      'polite'
    )
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull()
    // The page brings the one main while it streams in.
    expect(container.querySelector('main')).toBeNull()
  })

  it('says plainly when the page did not open, with Try again and the bar as a way out', async () => {
    const retry = vi.fn()
    render(<AudiencesError retry={retry} />)
    expect(screen.getAllByRole('main')).toHaveLength(1)
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Audiences did not open')
    expect(alert).toHaveTextContent('Nothing was changed.')
    expect(alert).not.toHaveTextContent(/Something went wrong|error/i)
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retry).toHaveBeenCalledTimes(1)
    const menu = within(screen.getByRole('navigation', { name: 'Main' }))
    expect(menu.getByRole('link', { name: 'Home' })).toHaveAttribute(
      'href',
      '/home'
    )
    expect(menu.getByRole('link', { name: 'Audiences' })).toHaveAttribute(
      'aria-current',
      'page'
    )
  })
})
