import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('./setup-actions', () => ({
  connectSetupKlaviyo: vi.fn(async () => ({})),
  followRival: vi.fn(async () => ({})),
  followSuggestion: vi.fn(async () => ({
    message: 'Tracking northwind.example.'
  })),
  hideRival: vi.fn(async () => ({
    message: 'Hidden. GROS will not suggest it again.'
  })),
  skipRivals: vi.fn(async () => ({})),
  finishSetup: vi.fn(async () => ({}))
}))

vi.mock('@/features/offers/plan-actions', () => ({
  addOffer: vi.fn(async () => ({})),
  removeOffer: vi.fn(async () => ({})),
  saveOfferPlan: vi.fn(async () => ({}))
}))

import type { OffersView } from '@/features/offers/page'
import type { KlaviyoState } from '@/features/settings/read-model'
import type { SetupView } from './flow'
import { setupFlow } from './flow-model'
import type { SetupRivals } from './rivals'
import {
  DiscountStep,
  FinishStep,
  KlaviyoStep,
  RivalsStep
} from './setup-steps'

afterEach(cleanup)

const klaviyo = (over: Partial<KlaviyoState> = {}): KlaviyoState => ({
  status: 'connected',
  mode: 'sample',
  keyStatus: null,
  accountLabel: 'Cedar Lane sample',
  keyHint: 'pk_abc••••wxyz',
  checkedAt: null,
  missingLater: [],
  ...over
})
const shop: OffersView = {
  currency: 'USD',
  maxDiscountPercent: null,
  capPercent: null,
  limitRevision: 0,
  codes: [],
  offers: [],
  plan: null,
  suggestions: [],
  live: []
}
const plan = {
  maxCost: 8,
  neverDiscount: [],
  newVisitor: { kind: 'none' as const },
  groups: [],
  revision: 1
}
function view(over: Partial<SetupView> = {}): SetupView {
  return {
    state: 'ready',
    owner: true,
    workspaceName: 'Cedar Lane',
    timezone: 'America/New_York',
    flow: setupFlow({
      domain: 'cedarlane.example',
      confirmedSite: 'cedarlane.example',
      klaviyoWorking: false,
      offersSet: false,
      footerChosen: false,
      following: 0,
      rivalsSkipped: false,
      finished: false
    }),
    brand: {
      name: 'Cedar Lane',
      domain: 'cedarlane.example',
      revision: 2,
      voice: '',
      prohibitions: ''
    },
    klaviyo: klaviyo({ status: 'none', accountLabel: null, keyHint: null }),
    liveKeys: false,
    keyCheck: 'sample',
    shop,
    found: null,
    reading: null,
    ...over
  }
}

describe('KlaviyoStep (UI-ONBd)', () => {
  it('asks the owner for the key, as a password, in sample mode words', () => {
    render(<KlaviyoStep view={view()} />)
    expect(
      screen.getByRole('heading', { level: 1, name: 'Connect Klaviyo' })
    ).toBeVisible()
    const key = screen.getByLabelText('Private API key')
    expect(key).toHaveAttribute('type', 'password')
    expect(key).toHaveAttribute('autocomplete', 'off')
    expect(
      screen.getByRole('button', { name: 'Connect Klaviyo' })
    ).toBeVisible()
    expect(screen.getByText(/we check the key’s format only/)).toBeVisible()
  })

  it('shows a working connection by its masked hint, with Continue', () => {
    render(<KlaviyoStep view={view({ klaviyo: klaviyo() })} />)
    expect(screen.getByText('Cedar Lane sample')).toBeVisible()
    expect(screen.getByText('pk_abc••••wxyz')).toBeVisible()
    expect(
      screen.getByText('Sample data. Nothing is sent to Klaviyo.')
    ).toBeVisible()
    expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute(
      'href',
      '/setup'
    )
    expect(screen.queryByLabelText('Private API key')).toBeNull()
  })

  it('says what is wrong and asks to reconnect: a refused key, or a sample once keys are live', () => {
    render(
      <KlaviyoStep
        view={view({
          klaviyo: klaviyo({ mode: 'live', keyStatus: 'refused' }),
          liveKeys: true,
          keyCheck: 'live'
        })}
      />
    )
    expect(
      screen.getByText('Klaviyo key stopped working. Reconnect with a new key.')
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Reconnect' })).toBeVisible()
    expect(
      screen.getByText(
        'We check the key with Klaviyo, then keep it encrypted. GROS makes drafts. Nothing is sent without you.'
      )
    ).toBeVisible()
    cleanup()
    render(
      <KlaviyoStep
        view={view({ klaviyo: klaviyo(), liveKeys: true, keyCheck: 'live' })}
      />
    )
    expect(
      screen.getByText(
        'Sample connection. Paste your real key to connect your Klaviyo.'
      )
    ).toBeVisible()
  })

  it('says when connecting is not switched on (live adapters, no live Klaviyo)', () => {
    render(<KlaviyoStep view={view({ keyCheck: 'off' })} />)
    expect(
      screen.getByText('Connecting Klaviyo is not switched on yet.')
    ).toBeVisible()
    // Not a dead end: Klaviyo cannot be skipped, so Home is one click away.
    expect(screen.getByRole('link', { name: 'Open Home' })).toHaveAttribute(
      'href',
      '/home'
    )
    expect(screen.queryByLabelText('Private API key')).toBeNull()
    expect(screen.queryByText(/Sample mode/)).toBeNull()
  })

  it('gives staff the state only', () => {
    render(<KlaviyoStep view={view({ owner: false })} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByLabelText('Private API key')).toBeNull()
  })
})

describe('DiscountStep (POP-OFFER-202)', () => {
  it('asks the owner for the limits and what new visitors get', () => {
    render(<DiscountStep view={view()} />)
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'What can GROS offer shoppers?'
      })
    ).toBeVisible()
    expect(
      screen.getByRole('combobox', { name: 'New visitor gets' })
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Confirm offers' })).toBeVisible()
  })

  it('gives staff what was chosen only', () => {
    render(<DiscountStep view={view({ owner: false })} />)
    expect(screen.getAllByText('Not set')).toHaveLength(2)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('radio')).toBeNull()
    cleanup()
    render(
      <DiscountStep
        view={view({
          owner: false,
          shop: { ...shop, maxDiscountPercent: 15, plan }
        })}
      />
    )
    expect(screen.getByText('15%')).toBeVisible()
    expect(screen.getByText('No offer')).toBeVisible()
  })
})

const rivals = (over: Partial<SetupRivals> = {}): SetupRivals => ({
  sample: true,
  following: [],
  suggestions: [
    {
      captureId: 'cap-1',
      domain: 'northwind.example',
      name: 'Northwind',
      industry: 'apparel',
      reason: 'Sells apparel like you',
      followable: true
    },
    {
      captureId: 'cap-2',
      domain: 'realbrand.com',
      name: 'Real Brand',
      industry: 'apparel',
      reason: 'Sells apparel like you',
      followable: false
    }
  ],
  ...over
})

describe('RivalsStep (UI-ONBe)', () => {
  it('suggests brands like the store with Follow (sample brands only) and Hide, and a website field', () => {
    render(<RivalsStep view={view()} rivals={rivals()} />)
    expect(
      screen.getByRole('heading', { level: 1, name: 'Your rivals' })
    ).toBeVisible()
    expect(screen.getByText('Northwind')).toBeVisible()
    // Each row's buttons say the brand's name to a screen reader.
    expect(
      screen.getByRole('button', { name: 'Follow: Northwind' })
    ).toBeVisible()
    expect(
      screen.queryByRole('button', { name: 'Follow: Real Brand' })
    ).toBeNull()
    expect(
      screen.getByRole('button', { name: 'Hide: Real Brand' })
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Follow' })).toBeVisible()
    expect(screen.getByLabelText('A brand’s website')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Skip for now' })).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Continue' })).toBeNull()
  })

  it('offers Follow only while there is room for another brand', () => {
    render(
      <RivalsStep
        view={view()}
        rivals={rivals({
          following: Array.from({ length: 10 }, (_, i) => `b${i}.example`)
        })}
      />
    )
    expect(screen.queryByRole('button', { name: /^Follow/ })).toBeNull()
    expect(screen.queryByLabelText('A brand’s website')).toBeNull()
    expect(
      screen.getByRole('button', { name: 'Hide: Northwind' })
    ).toBeVisible()
  })

  it('gives a real store no website field (real brands are not followed yet)', () => {
    render(
      <RivalsStep
        view={view()}
        rivals={rivals({ sample: false, suggestions: [] })}
      />
    )
    expect(screen.queryByLabelText('A brand’s website')).toBeNull()
    expect(screen.getByText('No brands to suggest yet.')).toBeVisible()
  })

  it('lists the brands followed, with Continue', () => {
    render(
      <RivalsStep
        view={view()}
        rivals={rivals({ following: ['northwind.example'] })}
      />
    )
    expect(screen.getByText('northwind.example')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute(
      'href',
      '/setup'
    )
    expect(screen.queryByRole('button', { name: 'Skip for now' })).toBeNull()
  })

  it('says when rivals or suggestions cannot be read, and gives staff no buttons', () => {
    render(<RivalsStep view={view()} rivals={null} />)
    expect(
      screen.getByText(/Your rivals could not be read just now/)
    ).toBeVisible()
    cleanup()
    render(<RivalsStep view={view()} rivals={rivals({ suggestions: null })} />)
    expect(
      screen.getByText('Suggestions could not be read just now.')
    ).toBeVisible()
    cleanup()
    render(<RivalsStep view={view({ owner: false })} rivals={rivals()} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})

describe('RivalsStep answers (UI-ONBe)', () => {
  const one = (followable: boolean) =>
    rivals({
      suggestions: [
        {
          captureId: 'cap-1',
          domain: 'northwind.example',
          name: 'Northwind',
          industry: 'apparel',
          reason: 'Sells apparel like you',
          followable
        }
      ]
    })

  it('keeps the answer when the last suggestion is hidden and the list empties', async () => {
    const { rerender } = render(
      <RivalsStep view={view()} rivals={one(false)} />
    )
    const hide = screen.getByRole('button', { name: 'Hide: Northwind' })
    await waitFor(() => expect(hide).toBeEnabled())
    await act(async () => fireEvent.click(hide))
    await waitFor(() =>
      expect(
        screen.getByText('Hidden. GROS will not suggest it again.')
      ).toBeVisible()
    )
    rerender(<RivalsStep view={view()} rivals={rivals({ suggestions: [] })} />)
    expect(screen.getByText('No brands to suggest yet.')).toBeVisible()
    expect(
      screen.getByText('Hidden. GROS will not suggest it again.')
    ).toBeVisible()
  })

  it('keeps the answer when the last suggestion is followed', async () => {
    const { rerender } = render(<RivalsStep view={view()} rivals={one(true)} />)
    const follow = screen.getByRole('button', { name: 'Follow: Northwind' })
    await waitFor(() => expect(follow).toBeEnabled())
    await act(async () => fireEvent.click(follow))
    await waitFor(() =>
      expect(screen.getByText('Tracking northwind.example.')).toBeVisible()
    )
    rerender(
      <RivalsStep
        view={view()}
        rivals={rivals({ suggestions: [], following: ['northwind.example'] })}
      />
    )
    expect(screen.getByText('Tracking northwind.example.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Continue' })).toBeVisible()
  })
})

describe('FinishStep (UI-ONBe)', () => {
  it('sums up what was set, with Finish setup for the owner only', () => {
    render(
      <FinishStep
        view={view({
          klaviyo: klaviyo(),
          shop: { ...shop, maxDiscountPercent: 0, plan }
        })}
      />
    )
    expect(
      screen.getByRole('heading', { level: 1, name: 'GROS is ready' })
    ).toBeVisible()
    expect(screen.getByText('cedarlane.example')).toBeVisible()
    expect(screen.getByText('Cedar Lane sample')).toBeVisible()
    expect(screen.getByText('No offer')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Make my popup' })).toBeVisible()
    cleanup()
    render(<FinishStep view={view({ owner: false })} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('withholds Finish while Brand waits for the website, with Home as the way on', () => {
    const waiting = view({
      klaviyo: klaviyo(),
      flow: setupFlow({
        domain: 'cedarlane.example',
        confirmedSite: null,
        siteReading: true,
        klaviyoWorking: true,
        offersSet: true,
        footerChosen: true,
        following: 0,
        rivalsSkipped: true,
        finished: false
      })
    })
    render(<FinishStep view={waiting} />)
    expect(
      screen.getByRole('heading', { level: 1, name: 'Almost ready' })
    ).toBeVisible()
    expect(
      screen.getByText(
        'We’ll ask you to confirm your brand once your website is read.'
      )
    ).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Finish setup' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Open Home' })).toHaveAttribute(
      'href',
      '/home'
    )
    cleanup()
    render(<FinishStep view={{ ...waiting, owner: false }} />)
    expect(
      screen.getByText(
        'We’ll ask you to confirm your brand once your website is read.'
      )
    ).toBeVisible()
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
