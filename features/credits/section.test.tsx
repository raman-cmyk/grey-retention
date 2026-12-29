import {
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const buyCredits = vi.hoisted(() =>
  vi.fn(async (_state: unknown, form: FormData) => ({
    error: `Refused ${form.getAll('amount').join()}`
  }))
)
vi.mock('./actions', () => ({ buyCredits }))
const router = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
import { CreditsBar } from './bar'
import { CreditNote, creditNoteWords } from './note'
import { CreditsSection } from './section'
import {
  creditCount,
  creditStopReason,
  creditStopWords,
  creditsUsed,
  creditWords,
  type CreditSummary,
  type CreditUsage
} from './summary'

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
})

afterEach(cleanup)
const credits = (over: Partial<CreditSummary> = {}): CreditSummary => ({
  plan: 'Starter',
  endsAt: '2027-01-14T09:00:00Z',
  includedMicro: 30_000_000,
  freeLeftMicro: 18_200_000,
  boughtLeftMicro: 20_000_000,
  dailyLimitMicro: 10_000_000,
  usedMicro: 11_800_000,
  stop: null,
  planOpen: true,
  added: [],
  ...over
})
const show = (
  over: Partial<CreditSummary> = {},
  rest: Partial<Parameters<typeof CreditsSection>[0]> = {}
) =>
  render(
    <CreditsSection
      credits={credits(over)}
      buying="open"
      timezone="UTC"
      {...rest}
    />
  )

const usage: CreditUsage = {
  jobs: [
    {
      kind: 'email',
      ref: 'e1',
      name: 'Last call for gift boxes',
      startsOn: null,
      micro: 2_140_000,
      at: '2026-12-28T09:00:00Z'
    },
    {
      kind: 'plan',
      ref: 'p1',
      name: null,
      startsOn: '2026-12-07',
      micro: 870_000,
      at: '2026-12-06T09:00:00Z'
    },
    {
      kind: 'other',
      ref: null,
      name: null,
      startsOn: null,
      micro: 4_000,
      at: '2026-12-05T09:00:00Z'
    }
  ],
  usual: { email: 2_000_000, plan: 900_000 }
}

describe('amounts', () => {
  it('counts whole credits, never more than there are', () => {
    expect(creditCount(18_199_999)).toBe('181')
    expect(creditCount(1_500_000_000)).toBe('15,000')
    expect(creditCount(-2_000_000)).toBe('-20')
    expect(creditCount(-20_000)).toBe('0')
    expect(creditWords(100_000)).toBe('1 credit')
  })
  it('shows small use in tenths, so it never reads as free', () => {
    expect(creditsUsed(4_000)).toBe('Under 0.1')
    expect(creditsUsed(870_000)).toBe('8.7')
    expect(creditsUsed(2_140_000)).toBe('21')
    expect(creditsUsed(0)).toBe('0')
  })
})

describe('Credits in Settings', () => {
  it('shows what is left, what comes back and what stays', () => {
    show()
    expect(screen.getByText('382 credits left')).toBeVisible()
    expect(screen.getByText('182 of 300')).toBeVisible()
    expect(screen.getByText('300 new credits on Jan 14, 2027')).toBeVisible()
    expect(screen.getByText('200 of 200')).toBeVisible()
    expect(
      screen.getByText('Used after the monthly ones. They never end')
    ).toBeVisible()
    // Nothing is said about emails before the store has made some.
    expect(screen.queryByText(/Enough for/)).toBeNull()
    expect(screen.queryByText('What work usually uses')).toBeNull()
    expect(screen.queryByText('Credits added')).toBeNull()
  })

  it('lists what each job really used, and what is usual', () => {
    show({}, { usage })
    const used = screen.getByRole('region', { name: 'Used this month' })
    expect(
      within(used)
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual([
      'Dec 28Last call for gift boxesEmail21',
      'Dec 6Dec 7 to Dec 2115-day plan8.7',
      'Dec 5Background workReading your brand, checks and testsUnder 0.1'
    ])
    expect(screen.getByText('Enough for about 19 new emails')).toBeVisible()
    expect(
      screen.getByRole('region', { name: 'What work usually uses' })
    ).toHaveTextContent('EmailAbout 2015-day planAbout 9')
  })

  it('opens the older jobs with a button', () => {
    show(
      {},
      {
        usage: {
          jobs: Array.from({ length: 12 }, (_, i) => ({
            ...usage.jobs[0]!,
            ref: `e${i}`
          })),
          usual: {}
        }
      }
    )
    expect(screen.getAllByRole('listitem')).toHaveLength(10)
    fireEvent.click(screen.getByRole('button', { name: 'Show all 12' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(12)
  })

  it('sells three packs in a window', () => {
    show({}, { usage })
    fireEvent.click(screen.getByRole('button', { name: 'Buy credits' }))
    const buy = screen.getByRole('dialog', { name: 'Buy credits' })
    expect(within(buy).getAllByRole('radio')).toHaveLength(3)
    expect(
      within(buy).getByRole('radio', { name: /^500 credits/ })
    ).toBeChecked()
    expect(within(buy).getByText('About 25 emails')).toBeVisible()
    fireEvent.click(within(buy).getByRole('radio', { name: /^200 credits/ }))
    expect(within(buy).getByRole('button', { name: 'Pay $20' })).toBeVisible()
    fireEvent.click(within(buy).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('asks for the amount on the button again after a refusal', async () => {
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Buy credits' }))
    fireEvent.click(screen.getByRole('radio', { name: /^200 credits/ }))
    for (const tries of [1, 2]) {
      fireEvent.click(screen.getByRole('button', { name: 'Pay $20' }))
      await vi.waitFor(() => expect(buyCredits).toHaveBeenCalledTimes(tries))
      await screen.findByText('Refused 20')
      await vi.waitFor(() =>
        expect(screen.getByRole('button', { name: 'Pay $20' })).toBeEnabled()
      )
    }
    expect(buyCredits.mock.calls.map(([, f]) => f.getAll('amount'))).toEqual([
      ['20'],
      ['20']
    ])
  })

  it('lists credits added and removed', () => {
    show({
      boughtLeftMicro: 4_000_000,
      added: [
        {
          id: 2,
          kind: 'removed',
          micro: -5_000_000,
          at: '2026-12-20T09:00:00Z'
        },
        {
          id: 1,
          kind: 'purchase',
          micro: 20_000_000,
          at: '2026-12-19T09:00:00Z'
        }
      ]
    })
    expect(screen.getByText('40 of 200')).toBeVisible()
    expect(
      screen.getAllByRole('listitem').map((item) => item.textContent)
    ).toEqual(['Dec 20, 2026Removed by GROS-50', 'Dec 19, 2026Bought200'])
  })

  it('sells only what this person can buy and use', () => {
    const cases = [
      [{}, 'not_owner', /Only this workspace’s owner buys credits/],
      [{}, 'closed', /Buying credits is not open yet/],
      [{ planOpen: false }, 'open', /Your plan has ended/]
    ] as const
    for (const [over, buying, words] of cases) {
      show(over, { buying })
      expect(screen.getByText(words)).toBeVisible()
      expect(screen.queryByRole('button')).toBeNull()
      cleanup()
    }
    show({}, { buying: 'sample' })
    fireEvent.click(screen.getByRole('button', { name: 'Buy credits' }))
    expect(screen.getByText('Test payment. No money is taken.')).toBeVisible()
  })

  it('says how the payment went, and when credits could not be read', () => {
    show({}, { notice: 'added' })
    expect(screen.getByRole('status')).toHaveTextContent('Payment received')
    // The bar over every screen is read again.
    expect(router.refresh).toHaveBeenCalledOnce()
    cleanup()
    // While it is being confirmed, nobody is asked to pay again.
    show(
      { stop: 'empty', freeLeftMicro: 0, boughtLeftMicro: 0 },
      { notice: 'checking', session: 'cs_test_1&x' }
    )
    expect(screen.getByRole('status')).toHaveTextContent('being confirmed')
    expect(screen.getByRole('link', { name: 'Check again' })).toHaveAttribute(
      'href',
      '/settings/credits?session=cs_test_1%26x'
    )
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByText(/You are out of/)).toBeNull()
    cleanup()
    show({}, { notice: 'constructor' })
    expect(screen.queryByRole('status')).toBeNull()
    expect(router.refresh).toHaveBeenCalledOnce()
    cleanup()
    render(<CreditsSection credits={null} buying="open" timezone="UTC" />)
    expect(screen.getByText(/could not be read just now/)).toBeVisible()
  })
})

describe('out of credits', () => {
  it('tells the owner in the bar, only while the plan runs', () => {
    const out = credits({ stop: 'empty', freeLeftMicro: 0, boughtLeftMicro: 0 })
    render(<CreditsBar credits={out} buying="open" />)
    expect(
      screen.getByText(
        'You are out of GROS credits. Buy more so GROS can plan and create emails.'
      )
    ).toBeVisible()
    expect(screen.getByRole('link', { name: 'Buy credits' })).toHaveAttribute(
      'href',
      '/settings/credits'
    )
    cleanup()
    // Nobody is told to buy what they cannot buy.
    for (const [buying, words] of [
      ['closed', /Ask GROS support for more/],
      ['not_owner', /Ask this workspace’s owner for more/]
    ] as const) {
      render(<CreditsBar credits={out} buying={buying} />)
      expect(screen.getByText(words)).toBeVisible()
      expect(screen.getByRole('link', { name: 'See credits' })).toBeVisible()
      expect(screen.queryByText(/Buy/)).toBeNull()
      cleanup()
    }
    for (const none of [
      null,
      credits(),
      credits({ stop: 'daily' }),
      credits({ stop: 'empty', planOpen: false })
    ]) {
      const { container } = render(<CreditsBar credits={none} buying="open" />)
      expect(container).toBeEmptyDOMElement()
      cleanup()
    }
  })

  it('stops new work in plain words', () => {
    const none = { freeLeftMicro: 0, boughtLeftMicro: 0 }
    expect(creditStopWords(credits(), 'open')).toBeNull()
    expect(creditStopWords(credits({ stop: 'empty', ...none }), 'open')).toBe(
      'You are out of GROS credits. Buy more in Settings, under Credits.'
    )
    expect(creditStopWords(credits({ stop: 'empty', ...none }), 'closed')).toBe(
      'You are out of GROS credits. Ask GROS support for more.'
    )
    expect(
      creditStopReason(
        credits({ stop: 'empty', freeLeftMicro: 0, boughtLeftMicro: 850_000 })
      )
    ).toBe('You have only 8 credits left, too little to start new work.')
    expect(creditStopWords(credits({ stop: 'daily' }), 'not_owner')).toBe(
      'GROS uses up to 100 credits of your monthly ones a day, and today’s are used up. You can go on tomorrow. Ask this workspace’s owner for more.'
    )
    // The plan's own words come from where the work starts.
    expect(
      creditStopWords(credits({ stop: 'empty', planOpen: false }), 'open')
    ).toBeNull()
  })
})

describe('beside a button that starts work', () => {
  it('says what such work usually took, never a guess', () => {
    const left = { leftMicro: 19_400_000, usual: usage.usual }
    expect(creditNoteWords(left, { emails: 3 })).toEqual({
      text: 'Usually about 60 credits for 3 emails. You have 194 credits.',
      short: false
    })
    expect(creditNoteWords(left, { plans: 1 })?.text).toBe(
      'Usually about 9 credits. You have 194 credits.'
    )
    expect(
      creditNoteWords({ ...left, leftMicro: 800_000 }, { emails: 1 })
    ).toEqual({
      text: 'Usually about 20 credits. You have 8 credits.',
      short: true
    })
    expect(creditNoteWords({ ...left, usual: {} }, { emails: 1 })?.text).toBe(
      'You have 194 credits.'
    )
    // A text message uses no AI, and staff do not see credits.
    expect(creditNoteWords(left, { emails: 0 })).toBeNull()
    expect(
      creditNoteWords({ leftMicro: null, usual: {} }, { emails: 1 })
    ).toBeNull()
  })

  it('keeps the page’s own words when credits cannot be read', async () => {
    const fetched = vi.fn(async () => new Response('{}', { status: 401 }))
    vi.stubGlobal('fetch', fetched)
    render(<CreditNote emails={1}>Review your message.</CreditNote>)
    await vi.waitFor(() => expect(fetched).toHaveBeenCalledOnce())
    expect(screen.getByText('Review your message.')).toBeVisible()
    vi.unstubAllGlobals()
  })
})
