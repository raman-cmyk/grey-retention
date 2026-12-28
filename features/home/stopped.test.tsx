import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ needs: vi.fn(), history: vi.fn() }))
vi.mock('@/features/needs/read', () => ({ readNeeds: m.needs }))
vi.mock('@/features/onboarding/history/read', () => ({
  readKlaviyoHistory: m.history
}))
vi.mock('@/features/popups/data', () => ({ untyped: (db: unknown) => db }))
import { needsOf } from '@/tests/fixtures/needs'
import { Stopped } from './stopped'
import { stoppedView, type StoppedFacts } from './stopped-model'
import { finishedEmails, readStopped } from './stopped-read'

const now = Date.parse('2026-12-28T00:00:00Z')
const refused = { klaviyo: { state: 'refused', chatEnded: false } } as const
const none: StoppedFacts = {
  livePopups: null,
  scheduled: null,
  claudeWorking: null,
  claudeQueued: null,
  finishedEmails: null,
  signups: null,
  freshSends: null
}
beforeEach(() => {
  vi.clearAllMocks()
  m.history.mockResolvedValue(null)
})
afterEach(cleanup)

describe('what stopped, and what goes on', () => {
  it('shows only lines with a real count', () => {
    const view = stoppedView(['klaviyo'], needsOf(refused), {
      ...none,
      livePopups: 1,
      scheduled: 3,
      claudeWorking: 0,
      finishedEmails: 2,
      signups: 1
    })
    expect(view).toEqual({
      title: 'Klaviyo stopped working',
      line: 'Nothing new goes to Klaviyo until you connect it again',
      fix: { href: '/settings?section=connections', label: 'Reconnect' },
      ownerOnly: true,
      working: [
        '3 emails already scheduled in Klaviyo',
        'Your live popup. New sign-ups are kept'
      ],
      waiting: [
        '2 finished emails to put in Klaviyo',
        '1 sign-up to send to your list'
      ],
      more: 0
    })
  })

  it('is gone once it works again, and never shows what could not be read', () => {
    expect(stoppedView(['klaviyo'], needsOf(), none)).toBeNull()
    expect(
      stoppedView(['klaviyo'], needsOf({ klaviyo: null }), none)
    ).toBeNull()
  })

  it('a quiet store line says nothing while no popup is live', () => {
    const needs = needsOf({
      storeLine: {
        installed: true,
        lastSeenAt: '2026-11-01T00:00:00Z',
        popupId: 'pop1'
      }
    })
    expect(
      stoppedView(['store_line'], needs, { ...none, livePopups: 0 })
    ).toBeNull()
    const view = stoppedView(['store_line'], needs, { ...none, livePopups: 1 })
    expect(view?.title).toBe('Your popup may not be showing')
    // Never calls that popup still working.
    expect(view?.working).toEqual([])
  })

  it('has one button for whoever can fix it, and hides empty cards', () => {
    const view = stoppedView(
      ['klaviyo', 'claude'],
      needsOf({
        ...refused,
        claude: { state: 'ended' }
      }),
      { ...none, scheduled: 1, claudeWorking: 4 }
    )!
    const { rerender } = render(<Stopped view={view} canFix />)
    expect(screen.getByRole('link', { name: 'Reconnect' })).toBeVisible()
    expect(
      screen.getByRole('link', { name: '1 more thing stopped' })
    ).toHaveAttribute('href', '/brand/needs')
    const working = screen.getByRole('region', { name: 'Still working' })
    expect(within(working).getAllByRole('listitem')).toHaveLength(1)
    expect(screen.queryByRole('region', { name: 'Waiting' })).toBeNull()
    rerender(<Stopped view={view} canFix={false} />)
    expect(screen.queryByRole('link', { name: 'Reconnect' })).toBeNull()
    expect(screen.getByText(/workspace owner can fix it/)).toBeVisible()
  })
})

describe('reading it', () => {
  type Rows = Record<string, unknown>[]
  /** A client whose tables answer with these rows (an Error fails). */
  const database = (tables: Record<string, Rows | Error>) => {
    const read: string[] = []
    const db = {
      from(table: string) {
        read.push(table)
        const rows = tables[table] ?? []
        const answer =
          rows instanceof Error
            ? { data: null, error: { message: rows.message } }
            : { data: rows, error: null }
        const query: Record<string, unknown> = {
          then: (ok: (v: unknown) => unknown) =>
            Promise.resolve(answer).then(ok)
        }
        for (const step of ['select', 'eq', 'in', 'gt', 'order', 'limit'])
          query[step] = () => query
        return query
      }
    }
    return { db: db as never, read }
  }
  const broken = { need: 'klaviyo', broken_at: '2026-12-27T00:00:00Z' }

  it('is one read on a normal day', async () => {
    const { db, read } = database({
      brand_needs: [
        // Never connected: that is setup, not a break.
        { need: 'klaviyo', broken_at: null },
        // Nothing stops without it.
        { need: 'offer_limit', broken_at: '2026-12-27T00:00:00Z' }
      ]
    })
    expect(await readStopped(db, null, 't', now)).toBeNull()
    expect(read).toEqual(['brand_needs'])
    expect(m.needs).not.toHaveBeenCalled()
  })

  it('counts saved records, and leaves out what it could not read', async () => {
    m.needs.mockResolvedValue(needsOf(refused))
    m.history.mockResolvedValue({
      live: true,
      history: {
        scheduled: [
          { sendAt: '2026-12-29T00:00:00Z' },
          { sendAt: '2026-12-20T00:00:00Z' }
        ],
        sent: []
      }
    })
    const { db } = database({
      brand_needs: [broken],
      brand_popups: new Error('no'),
      reference_campaigns: [
        {
          id: 'a',
          progress: 'Your Claude account is designing this email',
          updated_at: '2026-12-27T23:30:00Z'
        },
        // Its hour is over: nobody is making it.
        {
          id: 'b',
          progress: 'Your Claude account is designing this email',
          updated_at: '2026-12-27T20:00:00Z'
        },
        // Taken off the calendar.
        {
          id: 'c',
          progress: 'Your Claude account is designing this email',
          updated_at: '2026-12-27T23:30:00Z'
        }
      ],
      campaign_list_removals: [{ card_id: 'c' }],
      popup_signups: [
        {
          list_id: 'L1',
          state_detail: 'Not sent yet: Klaviyo did not answer.'
        },
        { list_id: null, state_detail: 'Kept in GROS.' },
        {
          list_id: 'L1',
          state_detail: 'Not sent: Klaviyo refused the sign-up.'
        }
      ]
    })
    expect(await readStopped(db, null, 't', now)).toMatchObject({
      working: [
        '1 email already scheduled in Klaviyo',
        '1 design your Claude is making'
      ],
      waiting: ['1 sign-up to send to your list']
    })
  })

  it('shows nothing when a read fails, and never throws', async () => {
    const { db } = database({ brand_needs: new Error('down') })
    expect(await readStopped(db, null, 't', now)).toBeNull()
    m.needs.mockRejectedValue(new Error('down'))
    expect(
      await readStopped(database({ brand_needs: [broken] }).db, null, 't', now)
    ).toBeNull()
  })

  it('counts the newest build of an email, real, ahead and not in Klaviyo', () => {
    const build = (slot: number, over: object = {}) => ({
      run_id: 'r',
      slot,
      state: 'failed',
      error_code: 'klaviyo_auth',
      sample: false,
      planned: '2026-12-30T10:00:00Z',
      ...over
    })
    expect(
      finishedEmails(
        [
          build(0),
          build(1, { state: 'push_queued', error_code: null }),
          build(2, { state: 'drafted' }),
          build(2),
          build(3, { error_code: 'copy_failed' }),
          build(4, { sample: true }),
          build(5, { planned: '2026-12-20T10:00:00Z' })
        ],
        now
      )
    ).toBe(2)
  })
})
