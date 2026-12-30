import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('./setup-actions', () => {
  const action = () => vi.fn(async () => ({}))
  return {
    saveStore: action(),
    connectSetupKlaviyo: action(),
    readStoreAgain: action(),
    confirmLook: action(),
    chooseProduct: action(),
    confirmPage: action(),
    correctCustomers: action(),
    saveWords: action(),
    saveDirection: action(),
    followRival: action(),
    followSuggestion: action(),
    hideRival: action(),
    skipRivals: action(),
    finishSetup: action()
  }
})
vi.mock('./setup-page', () => ({}))

import type { SetupView } from './flow'
import { confirmedSteps, setupFlow, type SetupRecords } from './flow-model'
import { SetupForm } from './setup-form'
import type { ProgressStep as Reader } from './progress'
import { defaultDirection, defaultLetter } from './choices'
import type { SetupExtras } from './setup-page'
import { readerReason, readerSteps } from './setup-readers'
import { SetupScreen } from './setup-screen'

afterEach(cleanup)

const records: SetupRecords = {
  domain: 'cedarlane.example',
  confirmedSite: null,
  klaviyoWorking: true,
  offersSet: false,
  footerChosen: false,
  confirmed: [],
  following: 0,
  rivalsSkipped: false,
  finished: false
}
const none: SetupRecords = { ...records, domain: null, klaviyoWorking: false }
const all: SetupRecords = {
  ...records,
  confirmedSite: 'cedarlane.example',
  offersSet: true,
  footerChosen: true,
  confirmed: confirmedSteps,
  rivalsSkipped: true
}
const reader = (
  key: Reader['key'],
  state: Reader['state'],
  failure?: string
): Reader => ({
  key,
  label: '',
  state,
  startedAt: null,
  finishedAt: null,
  seconds: null,
  ...(failure ? { failure } : {})
})
function view(over: Partial<SetupView> = {}, r = records): SetupView {
  return {
    state: 'ready',
    owner: true,
    workspaceName: 'Cedar Lane studio',
    timezone: 'America/New_York',
    flow: setupFlow(r),
    brand: {
      name: 'Cedar Lane',
      domain: 'cedarlane.example',
      revision: 2,
      voice: 'Calm',
      prohibitions: ''
    },
    klaviyo: {
      status: 'connected',
      mode: 'sample',
      keyStatus: null,
      accountLabel: 'Cedar Lane sample',
      keyHint: 'pk_abc••••wxyz',
      checkedAt: null,
      missingLater: []
    },
    liveKeys: false,
    keyCheck: 'sample',
    shop: null,
    choices: { confirmed: [], letter: null, direction: null },
    found: {
      logo: 'https://cedarlane.example/logo.png',
      colors: ['#1f3a2b', '#f4efe6'],
      fonts: ['Lora'],
      products: [],
      catalogRead: false
    },
    reading: {
      signedUpAt: '2026-11-16T10:00:00Z',
      steps: [
        reader('site', 'done'),
        reader('catalog', 'not_started'),
        reader('history', 'not_started'),
        reader('ads', 'skipped'),
        reader('reviews', 'working'),
        reader('plan', 'not_started')
      ],
      done: 1,
      elapsedSeconds: 60,
      firstPlanSeconds: null,
      onTarget: null
    },
    ...over
  }
}

const steps = () => screen.getByRole('list', { name: 'Steps' })
const title = (name: string) => screen.getByRole('heading', { level: 1, name })

describe('SetupScreen (ONB-NEW-001)', () => {
  it('shows the ten steps, done ones linking back and none ahead', () => {
    render(<SetupScreen view={view()} place="look" extras={{ known: null }} />)
    expect(within(steps()).getAllByRole('listitem')).toHaveLength(10)
    expect(within(steps()).getAllByRole('link')).toHaveLength(1)
    expect(
      within(steps()).getByRole('link', { name: /Connect/ })
    ).toHaveAttribute('href', '/setup?step=connect')
    expect(within(steps()).getByText('Look').closest('li')).toHaveAttribute(
      'aria-current',
      'step'
    )
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  it('says when setup cannot be read, with one way to try again', () => {
    render(
      <SetupScreen
        view={view({ state: 'unreadable', flow: null })}
        place="connect"
      />
    )
    expect(title('Setup did not open')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute(
      'href',
      '/setup'
    )
    expect(screen.queryByRole('list', { name: 'Steps' })).toBeNull()
  })

  it('marks each step by its own record, and keeps the page beside a step on it', () => {
    render(
      <SetupScreen
        view={view({}, { ...records, offersSet: true })}
        place="learn"
      />
    )
    const card = (name: string) =>
      within(steps()).getByText(name).closest('li')!
    expect(card('Offers')).toHaveTextContent(', done')
    expect(card('Words')).toHaveTextContent(', to do')
    expect(card('Look')).toHaveTextContent(', now')
    expect(card('Connect')).toHaveAttribute('aria-current', 'step')
    // Offers is done, but ahead of Now: no link.
    expect(within(steps()).queryByRole('link', { name: /Offers/ })).toBeNull()
  })

  it('moves the focus to the new page’s title only when the page changes', () => {
    const { rerender } = render(<SetupScreen view={view()} place="connect" />)
    const first = title('Connect your store')
    // The first time setup opens, nothing moves the focus.
    expect(first).not.toHaveFocus()
    expect(first).toHaveAttribute('tabindex', '-1')
    rerender(<SetupScreen view={view()} place="look" />)
    expect(title('Your look')).toHaveFocus()
  })

  it('gives staff no button to change or finish anything, on any page', () => {
    const staff = view({ owner: false }, all)
    const known = {
      products: [product('p1', 'Candle')],
      colors: ['#1f3a2b'],
      fonts: [],
      logo: { onLight: null, onDark: null },
      facts: [],
      unread: []
    } as unknown as SetupExtras['known']
    for (const place of [
      'connect',
      'claude',
      'learn',
      'look',
      'products',
      'customers',
      'angles',
      'words',
      'growth',
      'offers',
      'rivals',
      'check'
    ] as const) {
      render(
        <SetupScreen
          view={staff}
          place={place}
          extras={{
            known,
            products: new Set<string>(),
            customers: { who: ['New parents'], love: [], worries: [] },
            needs: []
          }}
        />
      )
      const main = within(screen.getByRole('main'))
      expect(main.queryAllByRole('button'), place).toEqual([])
      expect(main.queryAllByRole('textbox'), place).toEqual([])
      cleanup()
    }
  })
})

describe('Connect (ONB-NEW-001)', () => {
  const fresh = view(
    {
      brand: null,
      klaviyo: { ...view().klaviyo!, status: 'none' }
    },
    none
  )
  it('asks a new owner for the website and the Klaviyo key, and offers no way on yet', () => {
    render(<SetupScreen view={fresh} place="connect" />)
    // The workspace's own name until a store name is saved.
    expect(screen.getByLabelText('Store name')).toHaveValue('Cedar Lane studio')
    expect(screen.getByLabelText('Your store’s address')).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Save store' })).toBeVisible()
    const key = screen.getByLabelText('Private API key')
    expect(key).toHaveAttribute('type', 'password')
    expect(key).toHaveAttribute('autocomplete', 'off')
    expect(
      screen.getByText('Sample mode: only the key’s format is checked.')
    ).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Read my store' })).toBeNull()
  })

  it('shows what is saved, with the change form closed, and goes on', () => {
    render(<SetupScreen view={view()} place="connect" />)
    expect(screen.getByText('cedarlane.example')).toBeVisible()
    expect(screen.getByText('pk_abc••••wxyz')).toBeVisible()
    expect(
      screen.getByText('Sample data. Nothing is sent to Klaviyo.')
    ).toBeVisible()
    expect(
      screen.getByText('Change website').closest('details')
    ).not.toHaveAttribute('open')
    expect(screen.queryByLabelText('Private API key')).toBeNull()
    expect(screen.getByRole('link', { name: 'Read my store' })).toHaveAttribute(
      'href',
      '/setup?step=learn'
    )
  })

  it('says what is wrong with a key and asks for a new one', () => {
    const live = { liveKeys: true, keyCheck: 'live' as const }
    const k = view().klaviyo!
    render(
      <SetupScreen
        view={view({
          ...live,
          klaviyo: { ...k, mode: 'live', keyStatus: 'refused' }
        })}
        place="connect"
      />
    )
    expect(
      screen.getByText('Klaviyo key stopped working. Reconnect with a new key.')
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Reconnect' })).toBeVisible()
    cleanup()
    render(<SetupScreen view={view(live)} place="connect" />)
    expect(
      screen.getByText(
        'Sample connection. Paste your real key to connect your Klaviyo.'
      )
    ).toBeVisible()
  })

  it('is no dead end when connecting is not switched on', () => {
    render(
      <SetupScreen
        view={{ ...fresh, brand: view().brand, keyCheck: 'off' }}
        place="connect"
      />
    )
    expect(
      screen.getByText('Connecting Klaviyo is not switched on yet.')
    ).toBeVisible()
    expect(screen.getByRole('link', { name: 'Open Home' })).toHaveAttribute(
      'href',
      '/home'
    )
    expect(screen.queryByLabelText('Private API key')).toBeNull()
  })
})

describe('Connect Claude (ONB-NEW-001)', () => {
  const link = {
    url: 'https://gros.example/mcp',
    connected: false,
    lastSeen: null
  }
  it('marks a task done only when GROS knows it', () => {
    render(
      <SetupScreen view={view()} place="claude" extras={{ claude: link }} />
    )
    expect(screen.getByLabelText('Connector URL')).toHaveValue(link.url)
    expect(screen.getByText('Add GROS first')).toBeVisible()
    expect(screen.queryByText('Done')).toBeNull()
    cleanup()
    render(
      <SetupScreen
        view={view()}
        place="claude"
        extras={{ claude: { ...link, connected: true } }}
      />
    )
    expect(screen.getByText('Done')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Run test' })).toBeVisible()
    expect(screen.queryByText('It works')).toBeNull()
    cleanup()
    render(
      <SetupScreen
        view={view()}
        place="claude"
        extras={{
          claude: { ...link, connected: true, lastSeen: '2026-12-28T10:00:00Z' }
        }}
      />
    )
    expect(screen.getByText('It works')).toBeVisible()
  })

  it('says when it is not switched on, or could not be read', () => {
    render(
      <SetupScreen
        view={view()}
        place="claude"
        extras={{ claude: { ...link, url: null } }}
      />
    )
    expect(
      screen.getByText('Connecting Claude is not switched on yet.')
    ).toBeVisible()
    cleanup()
    render(<SetupScreen view={view()} place="claude" />)
    expect(screen.getByText(/could not be read just now/)).toBeVisible()
  })
})

describe('Studying your brand (ONB-NEW-001)', () => {
  it('shows the readers while they read, each failure in its own words, with Try again', () => {
    render(<SetupScreen view={view()} place="learn" />)
    expect(title('Studying your brand')).toBeVisible()
    expect(screen.getByText('Read your website')).toBeVisible()
    expect(screen.getByText('No ads to read')).toBeVisible()
    expect(screen.getByText('Reading your reviews')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    cleanup()
    const failed = view()
    failed.reading!.steps[0] = reader('site', 'failed', 'transient')
    failed.reading!.steps[1] = reader('catalog', 'failed', 'auth')
    render(<SetupScreen view={failed} place="learn" />)
    expect(
      screen.getByText('Your website did not answer. Try again in a minute.')
    ).toBeVisible()
    expect(
      screen.getByText(
        'Klaviyo refused the key. Reconnect Klaviyo, then try again.'
      )
    ).toBeVisible()
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1)
  })

  it('says each reader’s reason by its failure', () => {
    expect(readerReason('ads', 'rate_limit')).toBe(
      'The ad library asked us to slow down. Try again in a few minutes.'
    )
    expect(readerReason('reviews', 'auth')).toBe(
      'Your reviews refused us. Try again later.'
    )
    expect(readerReason('history')).toBe(
      'Klaviyo could not be read. Try again.'
    )
    const never = view()
    never.reading!.steps[0] = reader('site', 'not_started')
    expect(readerSteps(never)[0]).toMatchObject({
      state: 'failed',
      notice: true,
      text: 'Your website is not read yet',
      reason: 'Press Try again to read it.'
    })
    expect(readerSteps({ ...never, owner: false })[0]).toMatchObject({
      text: 'Your website is not read yet',
      reason: 'Only the workspace owner can start reading it.'
    })
  })

  it('says the ads and reviews are not read yet when none of their reads is this website’s (ONB-SITEa)', () => {
    // Website A read, then changed to B: A's reads do not count for B.
    const changed = view()
    changed.reading!.steps = [
      reader('site', 'waiting'),
      reader('catalog', 'not_started'),
      reader('history', 'not_started'),
      reader('ads', 'not_started'),
      reader('reviews', 'not_started'),
      reader('plan', 'not_started')
    ]
    expect(readerSteps(changed)).toEqual([
      { text: 'Reading your website', state: 'next', reason: undefined },
      {
        text: 'Your ads are not read yet',
        state: 'failed',
        notice: true,
        reason: 'Press Try again to read them.'
      },
      {
        text: 'Your reviews are not read yet',
        state: 'failed',
        notice: true,
        reason: 'Press Try again to read them.'
      }
    ])
    // Staff have no Try again, so they are not told to press it.
    expect(
      readerSteps({ ...changed, owner: false }).map((s) => s.reason)
    ).toEqual([
      undefined,
      'Only the workspace owner can start reading them.',
      'Only the workspace owner can start reading them.'
    ])
  })
})

const product = (id: string, name: string, over: object = {}) => ({
  id,
  title: name,
  image: 'https://cedarlane.example/p.jpg',
  price: '$20',
  rank: null,
  stock: 5,
  hiddenReason: null,
  newArrival: false,
  ...over
})
const known = (over: object = {}) =>
  ({
    products: [],
    colors: ['#1f3a2b', '#f4efe6'],
    colorsRevision: 1,
    fonts: [],
    logo: { onLight: 'https://cedarlane.example/logo.png', onDark: null },
    facts: [],
    unread: [],
    ...over
  }) as unknown as NonNullable<SetupExtras['known']>

describe('Look (ONB-NEW-001)', () => {
  it('shows what was found and says what was not, confirming the website shown', () => {
    const { container } = render(
      <SetupScreen view={view()} place="look" extras={{ known: known() }} />
    )
    expect(screen.getByText('For light backgrounds')).toBeVisible()
    expect(screen.getByText('For dark backgrounds · Not found')).toBeVisible()
    expect(screen.getByText('#1F3A2B')).toBeVisible()
    expect(container.querySelector('input[name="site"]')).toHaveValue(
      'cedarlane.example'
    )
    expect(screen.getByRole('button', { name: 'Looks right' })).toBeVisible()
  })

  it('cannot be confirmed while it is read, and lets him go on', () => {
    const waiting = view({}, { ...records, siteReading: true })
    render(
      <SetupScreen view={waiting} place="look" extras={{ known: known() }} />
    )
    expect(screen.queryByRole('button', { name: 'Looks right' })).toBeNull()
    expect(
      screen.getByRole('link', { name: 'Go on to Products' })
    ).toHaveAttribute('href', '/setup?step=products')
    expect(within(steps()).getByText('Reading your website')).toBeVisible()
  })

  it('never offers to confirm a look that could not be read', () => {
    render(<SetupScreen view={view()} place="look" extras={{ known: null }} />)
    expect(screen.getByText(/Your look could not be read/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Looks right' })).toBeNull()
  })

  it('offers Try again when the website’s read failed, and still lets him confirm', () => {
    const failed = view()
    failed.reading!.steps[0] = reader('site', 'failed', 'transient')
    render(
      <SetupScreen view={failed} place="look" extras={{ known: known() }} />
    )
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Looks right' })).toBeVisible()
  })
})

describe('Products (ONB-NEW-001)', () => {
  const show = (extras: SetupExtras, v = view()) =>
    render(<SetupScreen view={v} place="products" extras={extras} />)
  const row = (name: string) =>
    screen.getByText(name, { selector: 'strong' }).closest('li')!

  it('puts what needs him first, then ready, then never', () => {
    show({
      known: known({
        products: [
          product('a', 'Oak tray', { rank: 1 }),
          product('b', 'Linen runner', { stock: 0 }),
          product('c', 'Walnut box', { image: null, hiddenReason: 'no_image' }),
          product('d', 'Olive spoon', { hiddenReason: 'owner_hidden' }),
          product('e', 'Beeswax oil', { stock: null }),
          product('f', 'Salt box')
        ]
      }),
      // f is back in stock since: an ordinary product again.
      products: new Set(['e', 'f'])
    })
    expect(screen.getByText('2 left')).toBeVisible()
    expect(row('Oak tray')).toHaveTextContent('$20 · Best seller')
    expect(
      screen.getByRole('button', { name: 'Still promote it: Linen runner' })
    ).toBeVisible()
    expect(row('Walnut box')).toHaveTextContent('No photo found')
    expect(row('Beeswax oil')).toHaveTextContent('You still promote it')
    expect(row('Salt box')).not.toHaveTextContent('Sold out')
    expect(
      screen.getByRole('button', { name: 'Allow again: Olive spoon' })
    ).toBeVisible()
  })

  it('never says none when they could not be read', () => {
    for (const extras of [
      { known: null, products: new Set<string>() },
      { known: known(), products: null },
      { known: known({ unread: ['products'] }), products: new Set<string>() }
    ]) {
      show(extras)
      expect(screen.getByText(/Your products could not be read/)).toBeVisible()
      expect(screen.queryByRole('button', { name: 'Looks right' })).toBeNull()
      cleanup()
    }
  })

  it('says why a sample connection has none', () => {
    show({ known: known(), products: new Set<string>() })
    expect(
      screen.getByText(/^Sample connection\. Your products show/)
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Looks right' })).toBeVisible()
  })
})

describe('Customers and Angles (ONB-NEW-001)', () => {
  it('shows each line with its own edit, and says what was not found', () => {
    render(
      <SetupScreen
        view={view()}
        place="customers"
        extras={{
          customers: { who: ['New parents'], love: [], worries: [] },
          orders: [{ label: 'Usual order', value: '$61' }]
        }}
      />
    )
    expect(screen.getByText('$61')).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Not them: New parents' })
    ).toBeVisible()
    expect(
      screen.getByText('GROS found no reviews that say it yet')
    ).toBeVisible()
    cleanup()
    render(
      <SetupScreen
        view={view()}
        place="customers"
        extras={{ customers: null }}
      />
    )
    expect(screen.getByText(/Your customers could not be read/)).toBeVisible()
  })

  it('needs one approved reason, or his skip', () => {
    const page = (approved: number) =>
      ({
        state: 'ready',
        emails: 'done',
        adsPrompt: 'Read my ads',
        approved,
        angles: [
          {
            id: 'a1',
            words: 'Lasts for years',
            state: approved ? 'approved' : 'suggested',
            evidence: 'Seen in 2 ads',
            bySales: false,
            revision: 1
          }
        ]
      }) as unknown as SetupExtras['angles']
    render(
      <SetupScreen view={view()} place="angles" extras={{ angles: page(0) }} />
    )
    expect(screen.getByText('Approve at least one')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Skip for now' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Looks right' })).toBeNull()
    cleanup()
    render(
      <SetupScreen view={view()} place="angles" extras={{ angles: page(1) }} />
    )
    expect(screen.getByText('1 approved')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Looks right' })).toBeVisible()
  })
})

describe('Words and Growth (ONB-NEW-001)', () => {
  it('shows the letter as he picks it', () => {
    render(
      <SetupScreen
        view={view({
          choices: { confirmed: [], letter: defaultLetter, direction: null }
        })}
        place="words"
        extras={{ known: known() }}
      />
    )
    // His saved words are none of the lines: they stay, as his own.
    expect(screen.getByRole('radio', { name: /My own words/ })).toBeChecked()
    expect(screen.getByLabelText('How your emails should sound')).toHaveValue(
      'Calm'
    )
    const letter = within(
      screen.getByRole('group', { name: 'Example text email' })
    )
    expect(letter.getByText(/^P\.S\./)).toBeVisible()
    fireEvent.click(screen.getByRole('checkbox', { name: 'P.S. line' }))
    expect(letter.queryByText(/^P\.S\./)).toBeNull()
    expect(letter.queryByText('Take a look')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Button' }))
    expect(letter.getByText('Take a look')).toBeVisible()
    // No founder's name was found: the team signs, and he is told so.
    expect(letter.getByText('The Cedar Lane team')).toBeVisible()
    expect(screen.getByText(/GROS found no founder’s name/)).toBeVisible()
  })

  it('opens a writing style, shows its emails and picks it (COPY-STYLE-001)', () => {
    // jsdom has no dialogs.
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '')
    }
    render(
      <SetupScreen view={view()} place="words" extras={{ known: known() }} />
    )
    fireEvent.click(screen.getByRole('button', { name: 'See examples: Bold' }))
    const open = () => within(screen.getByRole('dialog'))
    expect(open().getByRole('heading', { name: 'Bold' })).toBeVisible()
    fireEvent.click(open().getByRole('radio', { name: 'Offer' }))
    expect(open().getByText('15% off. Until Sunday')).toBeVisible()
    // The next style keeps the same email open, to compare.
    fireEvent.click(open().getByRole('button', { name: /^Next: Quiet/ }))
    expect(open().getByText('Fifteen percent, until Sunday')).toBeVisible()
    fireEvent.click(open().getByRole('button', { name: 'Use this style' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(
      screen.getByRole('radio', { name: /^Quiet and refined/ })
    ).toBeChecked()
  })

  it('keeps the mix at ten emails, and sends it', () => {
    const { container } = render(
      <SetupScreen
        view={view({
          choices: { confirmed: [], letter: null, direction: defaultDirection }
        })}
        place="growth"
      />
    )
    const sent = () =>
      ['offer', 'product', 'education', 'story'].map((k) =>
        Number(
          container.querySelector<HTMLInputElement>(`input[name="${k}"]`)!.value
        )
      )
    expect(sent()).toEqual([0, 5, 0, 5])
    fireEvent.click(
      screen.getByRole('button', { name: 'More emails for Sales' })
    )
    expect(sent()).toEqual([0, 6, 0, 4])
    fireEvent.click(screen.getByRole('checkbox', { name: /^Offers/ }))
    expect(sent().reduce((a, b) => a + b)).toBe(10)
    expect(sent()[0]).toBeGreaterThan(0)
  })
})

describe('Final check and Ready (ONB-NEW-001)', () => {
  const need = (key: string, state: string, over: object = {}) => ({
    key,
    label: key,
    detail: `${key} detail`,
    state,
    powers: ['emails'],
    fixBy: 'owner',
    ...over
  })
  it('names each step still open, and holds Finish back', () => {
    render(
      <SetupScreen
        view={view({}, { ...all, confirmedSite: null, siteReading: true })}
        place="check"
        extras={{ needs: [] }}
      />
    )
    expect(title('Almost ready')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Open: Look' })).toHaveAttribute(
      'href',
      '/setup?step=look'
    )
    expect(screen.queryByRole('button', { name: 'Finish' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Open Home' })).toBeVisible()
  })

  it('shows every need in its own state, never none when unreadable', () => {
    render(
      <SetupScreen
        view={view({}, all)}
        place="check"
        extras={{
          needs: [
            need('logo', 'ready'),
            need('store_line', 'stand_in', { powers: ['popups'] })
          ] as unknown as SetupExtras['needs']
        }}
      />
    )
    expect(title('Final check')).toBeVisible()
    expect(screen.getByText('logo').closest('li')).toHaveTextContent('Ready')
    expect(screen.getByText('store_line').closest('li')).toHaveTextContent(
      'Works without it'
    )
    expect(screen.getByRole('button', { name: 'Finish' })).toBeVisible()
    cleanup()
    render(
      <SetupScreen
        view={view({}, all)}
        place="check"
        extras={{ needs: null }}
      />
    )
    expect(screen.getByText(/The check could not be read/)).toBeVisible()
  })

  it('says where to start once setup is finished', () => {
    render(
      <SetupScreen
        view={view({}, { ...all, finished: true })}
        place="ready"
        extras={{ needs: [], claude: null }}
      />
    )
    expect(title('GROS is ready')).toBeVisible()
    for (const [name, href] of [
      ['Plan my emails', '/plan'],
      ['Make my popup', '/popups/new'],
      ['Connect Claude', '/setup?step=claude'],
      ['Open Home', '/home']
    ] as const)
      expect(screen.getByRole('link', { name })).toHaveAttribute('href', href)
  })
})

describe('SetupForm (UI-ONBb)', () => {
  it('moves the focus to the first refused field, its error linked to it', async () => {
    const action = vi.fn(async () => ({
      fields: { website: 'Enter your store’s website, like cedarlane.com.' }
    }))
    render(
      <SetupForm
        action={action}
        label="Save store"
        fields={[
          { name: 'name', label: 'Store name', defaultValue: 'Cedar Lane' },
          { name: 'website', label: 'Website', defaultValue: 'not a site' }
        ]}
      />
    )
    const button = screen.getByRole('button', { name: 'Save store' })
    await waitFor(() => expect(button).toBeEnabled())
    await act(async () => fireEvent.click(button))
    const website = screen.getByLabelText('Website')
    await waitFor(() => expect(website).toHaveFocus())
    expect(website).toHaveAttribute('aria-invalid', 'true')
    expect(website).toHaveAccessibleDescription(
      'Enter your store’s website, like cedarlane.com.'
    )
    // What was typed stays to be fixed.
    expect(website).toHaveValue('not a site')
  })
})
