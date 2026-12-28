import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./actions', () => ({ buyCredits: vi.fn() }))
const router = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
import { CreditsBar } from './bar'
import { CreditsSection } from './section'
import {
  creditMoney,
  creditStopReason,
  creditStopWords,
  type CreditSummary
} from './summary'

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

describe('creditMoney', () => {
  it('never shows more than there is', () => {
    expect(creditMoney(18_199_999)).toBe('$18.19')
    expect(creditMoney(0)).toBe('$0.00')
    expect(creditMoney(-2_000_000)).toBe('-$2.00')
  })
})

describe('Credits in Settings', () => {
  it('shows what is left, what comes back and what stays', () => {
    show()
    expect(screen.getByText('$38.20 left')).toBeVisible()
    expect(
      screen.getByText(
        '$18.20 of your $30.00 free credits. They start again on Jan 14, 2027.'
      )
    ).toBeVisible()
    expect(
      screen.getByText(/^\$20\.00 of extra credits\. They stay/)
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Buy credits' })).toBeVisible()
    expect(screen.getAllByRole('radio')).toHaveLength(3)
    expect(screen.getByRole('radio', { name: '$20' })).toBeChecked()
    expect(screen.queryByText('Credits added')).toBeNull()
  })

  it('lists credits added and removed', () => {
    show({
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
    expect(
      screen.getAllByRole('listitem').map((item) => item.textContent)
    ).toEqual(['Dec 20, 2026-$5.00Removed by GROS', 'Dec 19, 2026$20.00Bought'])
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
    ).toBe(
      'You have only $0.85 of GROS credits left, too little to start new work.'
    )
    expect(creditStopWords(credits({ stop: 'daily' }), 'not_owner')).toBe(
      'GROS uses up to $10.00 of free credits a day, and today’s are used up. You can go on tomorrow. Ask this workspace’s owner for more.'
    )
    // The plan's own words come from where the work starts.
    expect(
      creditStopWords(credits({ stop: 'empty', planOpen: false }), 'open')
    ).toBeNull()
  })
})
