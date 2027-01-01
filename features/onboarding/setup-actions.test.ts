// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  env: { AUTH_MODE: 'supabase' as string },
  context: vi.fn(),
  createClient: vi.fn(),
  site: vi.fn(),
  ads: vi.fn(),
  reviews: vi.fn(),
  catalog: vi.fn(),
  history: vi.fn(),
  readNow: vi.fn(),
  connectKlaviyo: vi.fn(),
  trackDomain: vi.fn(),
  hideBrand: vi.fn(),
  setupReadModel: vi.fn(),
  footer: vi.fn(),
  correct: vi.fn(),
  rewrite: vi.fn(),
  revalidatePath: vi.fn(),
  redirect: vi.fn((to: string) => {
    throw Object.assign(new Error('NEXT_REDIRECT'), { to })
  })
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.context
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.createClient }))
vi.mock('@/lib/env/server', () => ({
  getServerEnvironment: () => mocks.env
}))
vi.mock('./site/start', () => ({ startSiteReading: mocks.site }))
vi.mock('./ads/start', () => ({ startAdsReading: mocks.ads }))
vi.mock('./reviews/start', () => ({ startReviewsReading: mocks.reviews }))
vi.mock('./catalog/start', () => ({ startCatalogReading: mocks.catalog }))
vi.mock('./read-now', () => ({ readStoreSoon: mocks.readNow }))
vi.mock('./history/start', () => ({ startHistoryReading: mocks.history }))
vi.mock('@/features/connections/actions', () => ({
  connectKlaviyo: mocks.connectKlaviyo
}))
vi.mock('@/features/library/inspirations/actions', () => ({
  trackDomain: mocks.trackDomain
}))
vi.mock('@/features/inspiration/actions', () => ({
  hideBrand: mocks.hideBrand
}))
vi.mock('@/features/brand-footer/data', () => ({
  readFooterStyle: mocks.footer
}))
vi.mock('./brand-book-corrections', () => ({ correctBrandBook: mocks.correct }))
vi.mock('./brand-book-writes', () => ({ rewriteBrandBookSoon: mocks.rewrite }))
vi.mock('./flow', () => ({ setupReadModel: mocks.setupReadModel }))
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))

import { confirmedSteps, setupFlow } from './flow-model'
import {
  chooseProduct,
  confirmLook,
  confirmPage,
  connectSetupKlaviyo,
  correctCustomers,
  finishSetup,
  followRival,
  followSuggestion,
  hideRival,
  readStoreAgain,
  saveDirection,
  saveStore,
  saveWords,
  skipRivals
} from './setup-actions'
import { copyStyle } from '@/features/copy-styles/styles'

const owner = { tenantId: 'tenant-1', tenantRole: 'owner' }
type Answer = { data: unknown; error: unknown }

function database(
  rpc: Answer = { data: null, error: null },
  profile: Record<string, unknown> = {},
  tables: Record<string, unknown> = {}
) {
  const calls: { rpc: [string, unknown][]; filters: unknown[][] } = {
    rpc: [],
    filters: []
  }
  const db = {
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: (...args: unknown[]) => (calls.filters.push(args), chain),
        limit: async () => ({ data: tables[table] ?? [], error: null }),
        maybeSingle: async () => ({
          data:
            table in tables
              ? tables[table]
              : {
                  revision: 4,
                  positioning: 'Quiet weekends',
                  voice: 'Calm',
                  prohibitions: 'No claims',
                  brand_name: 'Cedar Lane',
                  domain: 'cedarlane.example',
                  ...profile
                },
          error: null
        })
      }
      return chain
    },
    rpc: async (name: string, args: unknown) => (
      calls.rpc.push([name, args]),
      rpc
    )
  }
  return { db, calls }
}

const form = (fields: Record<string, string>) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}
const redirected = async (work: Promise<unknown>) =>
  ((await work.catch((e: { to?: string }) => e)) as { to?: string }).to

const product = '00000000-0000-4000-8000-0000000000aa'
const newLine = {
  section: 'customers.who',
  action: 'add',
  value: 'New parents'
}
const words = {
  pick: 'warm',
  voice: '',
  prohibitions: 'No claims',
  feel: 'note',
  signer: 'team',
  link: 'text',
  ps: '1'
}
const direction = {
  offer: '2',
  product: '4',
  education: '2',
  story: '2',
  goal: 'loyal',
  slow: 'stay'
}

describe('setup actions (UI-ONBb)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.env.AUTH_MODE = 'supabase'
    mocks.context.mockResolvedValue(owner)
    mocks.footer.mockResolvedValue('logo')
    mocks.correct.mockResolvedValue(undefined)
    for (const start of [
      mocks.site,
      mocks.ads,
      mocks.reviews,
      mocks.catalog,
      mocks.history
    ])
      start.mockResolvedValue({ ok: true, jobId: 'job' })
  })

  it('saves the store with the profile’s own command, keeps the rest, and starts the readers', async () => {
    const { db, calls } = database()
    mocks.createClient.mockResolvedValue(db)
    const to = await redirected(
      saveStore(
        {},
        form({
          name: ' Cedar Lane ',
          website: 'https://WWW.CedarLane.example/shop'
        })
      )
    )
    expect(to).toBe('/setup?step=connect')
    expect(calls.filters).toContainEqual(['tenant_id', 'tenant-1'])
    expect(calls.rpc).toEqual([
      [
        'save_brand',
        {
          t: 'tenant-1',
          expected_revision: 4,
          brand_name: 'Cedar Lane',
          domain: 'cedarlane.example',
          positioning: 'Quiet weekends',
          voice: 'Calm',
          prohibitions: 'No claims'
        }
      ]
    ])
    for (const start of [mocks.site, mocks.ads, mocks.reviews])
      expect(start).toHaveBeenCalledWith(db, 'tenant-1')
    // Read at once, not at the next scheduled run (ONB-CLIENT-001).
    expect(mocks.readNow).toHaveBeenCalledOnce()
  })

  it('says what is wrong next to each field, and saves nothing', async () => {
    const { db, calls } = database()
    mocks.createClient.mockResolvedValue(db)
    expect(
      await saveStore({}, form({ name: 'C', website: 'not a site' }))
    ).toEqual({
      fields: {
        name: 'Enter your store’s name, 2 to 120 letters.',
        website: 'Enter your store’s website, like cedarlane.com.'
      }
    })
    expect(
      await saveStore({}, form({ name: 'Cedar Lane', website: 'cedar:8080' }))
    ).toEqual({
      fields: { website: 'Enter your store’s website, like cedarlane.com.' }
    })
    expect(calls.rpc).toEqual([])
    expect(mocks.site).not.toHaveBeenCalled()
  })

  it('refuses staff and admins on the server', async () => {
    for (const tenantRole of ['staff', 'admin']) {
      mocks.context.mockResolvedValue({ ...owner, tenantRole })
      const answer = {
        error: 'Only the workspace owner can set up your store.'
      }
      expect(
        await saveStore(
          {},
          form({ name: 'Cedar Lane', website: 'cedarlane.example' })
        )
      ).toEqual(answer)
      expect(
        await confirmLook({}, form({ site: 'cedarlane.example' }))
      ).toEqual(answer)
      expect(
        await chooseProduct({}, form({ product, choice: 'never' }))
      ).toEqual(answer)
      expect(await confirmPage({}, form({ step: 'products' }))).toEqual(answer)
      expect(await correctCustomers({}, form(newLine))).toEqual(answer)
      expect(await saveWords({}, form(words))).toEqual(answer)
      expect(await saveDirection({}, form(direction))).toEqual(answer)
      expect(await readStoreAgain()).toEqual(answer)
      expect(await connectSetupKlaviyo({}, form({ apiKey: 'pk_x' }))).toEqual(
        answer
      )
      expect(await followSuggestion({}, form({ domain: 'a.example' }))).toEqual(
        answer
      )
      expect(await hideRival({}, form({ capture: 'x' }))).toEqual(answer)
      expect(await skipRivals()).toEqual(answer)
      expect(await finishSetup()).toEqual(answer)
    }
    expect(mocks.createClient).not.toHaveBeenCalled()
    expect(mocks.connectKlaviyo).not.toHaveBeenCalled()
    expect(mocks.trackDomain).not.toHaveBeenCalled()
    expect(mocks.hideBrand).not.toHaveBeenCalled()
  })

  it('says the store changed in another window for a stale save (PT409)', async () => {
    mocks.createClient.mockResolvedValue(
      database({ data: null, error: { code: 'PT409' } }).db
    )
    expect(
      await saveStore(
        {},
        form({ name: 'Cedar Lane', website: 'cedarlane.example' })
      )
    ).toEqual({
      error: 'Your store was changed in another window. Open setup again.'
    })
  })

  it('says plainly when the save is refused, and starts no reader', async () => {
    const { db } = database({ data: null, error: { code: '40001' } })
    mocks.createClient.mockResolvedValue(db)
    expect(
      await saveStore(
        {},
        form({ name: 'Cedar Lane', website: 'cedarlane.example' })
      )
    ).toEqual({
      error: 'Your store was changed in another window. Open setup again.'
    })
    expect(mocks.site).not.toHaveBeenCalled()
  })

  it('still saves the store when a reader does not start (the study page offers Try again)', async () => {
    const { db } = database()
    mocks.createClient.mockResolvedValue(db)
    mocks.site.mockResolvedValue({ ok: false, code: 'unavailable' })
    expect(
      await redirected(
        saveStore(
          {},
          form({ name: 'Cedar Lane', website: 'cedarlane.example' })
        )
      )
    ).toBe('/setup?step=connect')
  })

  it('saves nothing in the demo', async () => {
    mocks.env.AUTH_MODE = 'demo'
    mocks.createClient.mockResolvedValue(database().db)
    expect(
      await saveStore(
        {},
        form({ name: 'Cedar Lane', website: 'cedarlane.example' })
      )
    ).toEqual({ error: 'Please sign in again. Nothing was changed.' })
    expect(mocks.site).not.toHaveBeenCalled()
  })

  it('confirms the look for the website shown, with the simple footer only when none was chosen', async () => {
    const shown = form({ site: 'cedarlane.example' })
    const { db, calls } = database()
    mocks.createClient.mockResolvedValue(db)
    const mark = [
      'save_onboarding_step',
      { t: 'tenant-1', step: 'brand', site_shown: 'cedarlane.example' }
    ]
    expect(await redirected(confirmLook({}, shown))).toBe('/setup')
    expect(calls.rpc).toEqual([mark])
    const none = database()
    mocks.createClient.mockResolvedValue(none.db)
    mocks.footer.mockResolvedValue(null)
    await redirected(confirmLook({}, shown))
    expect(none.calls.rpc).toEqual([
      ['set_brand_footer', { t: 'tenant-1', p_style: 'simple' }],
      mark
    ])
    // A footer that cannot be read is never written over.
    const unread = database()
    mocks.createClient.mockResolvedValue(unread.db)
    mocks.footer.mockRejectedValue(new Error('down'))
    expect(await confirmLook({}, shown)).toEqual({
      error: 'We could not save this step. Try again.'
    })
    expect(unread.calls.rpc).toEqual([])
  })

  it('never confirms a look blind: the website changed in another window', async () => {
    mocks.createClient.mockResolvedValue(
      database({ data: null, error: { code: 'PT409', details: 'changed' } }).db
    )
    expect(await confirmLook({}, form({ site: 'old.example' }))).toEqual({
      error:
        'Your website was changed in another window. Look at what was found again.'
    })
    mocks.createClient.mockResolvedValue(
      database({ data: null, error: { code: 'PT409', details: 'store' } }).db
    )
    expect(await confirmLook({}, form({ site: '' }))).toEqual({
      error: 'Save your store’s website first.'
    })
  })

  it('saves a choice about one product, and takes it back', async () => {
    const { db, calls } = database()
    mocks.createClient.mockResolvedValue(db)
    expect(await chooseProduct({}, form({ product, choice: 'never' }))).toEqual(
      { message: 'Saved. GROS will not promote it.' }
    )
    expect(await chooseProduct({}, form({ product, choice: 'none' }))).toEqual({
      message: 'Saved.'
    })
    expect(calls.rpc).toEqual([
      [
        'save_setup_product_choice',
        { t: 'tenant-1', product, p_choice: 'never' }
      ],
      ['save_setup_product_choice', { t: 'tenant-1', product, p_choice: null }]
    ])
    expect(
      await chooseProduct({}, form({ product: 'p1', choice: 'never' }))
    ).toEqual({ error: 'Choose a product first.' })
    expect(calls.rpc).toHaveLength(2)
    mocks.createClient.mockResolvedValue(
      database({ data: null, error: { code: 'P0002' } }).db
    )
    expect(
      await chooseProduct({}, form({ product, choice: 'sold_out_ok' }))
    ).toEqual({ error: 'This was not saved. Try again.' })
  })

  it('confirms a page he looked at; Angles needs one approved, or his skip', async () => {
    const { db, calls } = database()
    mocks.createClient.mockResolvedValue(db)
    const mark = (step: string) => [
      'save_setup_choice',
      { t: 'tenant-1', step }
    ]
    expect(await redirected(confirmPage({}, form({ step: 'products' })))).toBe(
      '/setup'
    )
    expect(await confirmPage({}, form({ step: 'angles' }))).toEqual({
      error: 'Approve at least one first.'
    })
    expect(calls.filters).toContainEqual(['state', 'approved'])
    expect(
      await redirected(confirmPage({}, form({ step: 'angles', skip: '1' })))
    ).toBe('/setup')
    expect(calls.rpc).toEqual([mark('products'), mark('angles')])
    mocks.createClient.mockResolvedValue(
      database(undefined, {}, { brand_angles: [{ id: 'a1' }] }).db
    )
    expect(await redirected(confirmPage({}, form({ step: 'angles' })))).toBe(
      '/setup'
    )
    // Words and Growth are saved with their answers, never by a bare mark.
    expect(await confirmPage({}, form({ step: 'words' }))).toEqual({
      error: 'Open setup again.'
    })
    mocks.createClient.mockResolvedValue(
      database({ data: null, error: { code: '42501' } }).db
    )
    expect(await confirmPage({}, form({ step: 'customers' }))).toEqual({
      error: 'Only the workspace owner can set up your store.'
    })
  })

  it('corrects one line about the customers in the Brand book, then rewrites it', async () => {
    const { db } = database()
    mocks.createClient.mockResolvedValue(db)
    expect(await correctCustomers({}, form(newLine))).toEqual({
      message: 'Saved.'
    })
    expect(mocks.correct).toHaveBeenLastCalledWith(db, 'tenant-1', {
      section: 'customers.who',
      action: 'add',
      original: null,
      value: 'New parents'
    })
    expect(mocks.rewrite).toHaveBeenCalledWith('tenant-1')
    expect(
      await correctCustomers(
        {},
        form({
          section: 'customers.worries',
          action: 'remove',
          original: 'Too small',
          value: 'ignored'
        })
      )
    ).toEqual({ message: 'Removed.' })
    expect(mocks.correct).toHaveBeenLastCalledWith(db, 'tenant-1', {
      section: 'customers.worries',
      action: 'remove',
      original: 'Too small',
      value: null
    })
  })

  it('says plainly why a customer line was not saved, and rewrites nothing', async () => {
    mocks.createClient.mockResolvedValue(database().db)
    for (const [fields, error] of [
      [{ ...newLine, value: ' ' }, 'Write the line first.'],
      [
        { ...newLine, action: 'replace', original: 'New parents' },
        'Change the words first.'
      ],
      [
        { ...newLine, value: 'x'.repeat(301) },
        'Keep the line to 300 characters.'
      ],
      [
        { ...newLine, section: 'voice.tone' },
        'Keep the line to 300 characters.'
      ]
    ] as const)
      expect(await correctCustomers({}, form(fields))).toEqual({ error })
    expect(mocks.correct).not.toHaveBeenCalled()
    mocks.correct.mockRejectedValue({ code: 'P0001', message: 'Already added' })
    expect(await correctCustomers({}, form(newLine))).toEqual({
      error: 'You already added this line.'
    })
    mocks.correct.mockRejectedValue(new Error('down'))
    expect(await correctCustomers({}, form(newLine))).toEqual({
      error: 'This was not saved. Try again.'
    })
    expect(mocks.rewrite).not.toHaveBeenCalled()
  })

  it('saves the voice he picked as his approved version, and how text emails read', async () => {
    const { db, calls } = database()
    mocks.createClient.mockResolvedValue(db)
    expect(await redirected(saveWords({}, form(words)))).toBe('/setup')
    expect(calls.rpc).toEqual([
      [
        'save_brand',
        {
          t: 'tenant-1',
          expected_revision: 4,
          brand_name: 'Cedar Lane',
          domain: 'cedarlane.example',
          positioning: 'Quiet weekends',
          voice: copyStyle('warm')!.voice,
          prohibitions: 'No claims'
        }
      ],
      ['approve_brand', { t: 'tenant-1', expected_revision: 5 }],
      [
        'save_setup_choice',
        {
          t: 'tenant-1',
          step: 'words',
          answer: {
            feel: 'note',
            signer: 'team',
            link: 'text',
            logo: false,
            photo: false,
            ps: true
          }
        }
      ]
    ])
    // His own words, unchanged and approved already: only the choice.
    const same = database(undefined, { approved_revision: 4 })
    mocks.createClient.mockResolvedValue(same.db)
    await redirected(
      saveWords({}, form({ ...words, pick: 'own', voice: 'Calm' }))
    )
    expect(same.calls.rpc.map(([name]) => name)).toEqual(['save_setup_choice'])
  })

  it('refuses words that say nothing or are too long, and a stale save', async () => {
    const { db, calls } = database()
    mocks.createClient.mockResolvedValue(db)
    expect(await saveWords({}, form({ ...words, pick: 'own' }))).toEqual({
      error: 'Write how you sound first.'
    })
    expect(await saveWords({}, form({ ...words, pick: 'loud' }))).toEqual({
      error: 'Pick a writing style first.'
    })
    expect(
      await saveWords({}, form({ ...words, prohibitions: 'x'.repeat(5001) }))
    ).toEqual({ error: 'Keep it under 5000 characters.' })
    expect(await saveWords({}, form({ ...words, feel: 'odd' }))).toEqual({
      error: 'Open setup again.'
    })
    expect(calls.rpc).toEqual([])
    mocks.createClient.mockResolvedValue(
      database({ data: null, error: { code: 'PT409' } }).db
    )
    expect(await saveWords({}, form(words))).toEqual({
      error: 'Your brand was changed in another window. Open setup again.'
    })
  })

  it('saves where the brand is going: ten emails, offers within the cap', async () => {
    const { db, calls } = database()
    mocks.createClient.mockResolvedValue(db)
    expect(await redirected(saveDirection({}, form(direction)))).toBe('/setup')
    expect(calls.rpc).toEqual([
      [
        'save_setup_choice',
        {
          t: 'tenant-1',
          step: 'growth',
          answer: {
            mix: { offer: 2, product: 4, education: 2, story: 2 },
            goal: 'loyal',
            slow: 'stay'
          }
        }
      ]
    ])
    expect(await saveDirection({}, form({ ...direction, story: '5' }))).toEqual(
      { error: 'Make your mix ten emails.' }
    )
    expect(
      (
        await saveDirection(
          {},
          form({ ...direction, offer: '6', product: '0' })
        )
      ).error
    ).toMatch(/^Keep offers to 4 of every 10 emails/)
    expect(calls.rpc).toHaveLength(1)
  })

  it('reads every reader again, the Klaviyo ones only once Klaviyo is connected', async () => {
    const { db } = database()
    mocks.createClient.mockResolvedValue(db)
    mocks.catalog.mockResolvedValue({ ok: false, code: 'connect_klaviyo' })
    mocks.history.mockResolvedValue({ ok: false, code: 'connect_klaviyo' })
    expect(await readStoreAgain()).toEqual({})
    for (const start of [
      mocks.site,
      mocks.ads,
      mocks.reviews,
      mocks.catalog,
      mocks.history
    ])
      expect(start).toHaveBeenCalledWith(db, 'tenant-1')
    mocks.catalog.mockResolvedValue({ ok: false, code: 'unavailable' })
    expect(await readStoreAgain()).toEqual({
      error: 'We could not start reading your store. Try again in a minute.'
    })
    mocks.catalog.mockResolvedValue({ ok: true, jobId: 'job' })
    mocks.ads.mockResolvedValue({ ok: false, code: 'unavailable' })
    expect((await readStoreAgain()).error).toBeDefined()
  })

  it('connects Klaviyo with the Klaviyo card’s action, then reads the catalog and history', async () => {
    const { db } = database()
    mocks.createClient.mockResolvedValue(db)
    mocks.connectKlaviyo.mockResolvedValue({ message: 'Klaviyo connected.' })
    const key = form({ apiKey: 'pk_sample_key' })
    expect(await redirected(connectSetupKlaviyo({}, key))).toBe(
      '/setup?step=connect'
    )
    expect(mocks.connectKlaviyo).toHaveBeenCalledWith({}, key)
    expect(mocks.catalog).toHaveBeenCalledWith(db, 'tenant-1')
    expect(mocks.history).toHaveBeenCalledWith(db, 'tenant-1')
    mocks.connectKlaviyo.mockResolvedValue({
      error: 'That is not a Klaviyo private key.'
    })
    expect(await connectSetupKlaviyo({}, key)).toEqual({
      fields: { apiKey: 'That is not a Klaviyo private key.' }
    })
  })

  it('follows a brand with the Competitors action, by its website or its row', async () => {
    mocks.createClient.mockResolvedValue(database().db)
    mocks.trackDomain.mockResolvedValue({ message: 'Tracking a.example.' })
    const site = form({ domain: 'a.example' })
    expect(await followRival({}, site)).toEqual({
      message: 'Tracking a.example.'
    })
    expect(mocks.trackDomain).toHaveBeenCalledWith({}, site)
    expect(await followSuggestion({}, site)).toEqual({
      message: 'Tracking a.example.'
    })
    // Refused and not followed: under the field, or by the row.
    mocks.createClient.mockResolvedValue(
      database(undefined, {}, { competitor_captures: null }).db
    )
    mocks.trackDomain.mockResolvedValue({ error: 'That is not a domain.' })
    mocks.revalidatePath.mockClear()
    expect(await followRival({}, site)).toEqual({
      fields: { domain: 'That is not a domain.' }
    })
    expect(await followSuggestion({}, site)).toEqual({
      error: 'That is not a domain.'
    })
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
  })

  it('takes a follow that was saved but could not ask for emails yet as followed, with a note', async () => {
    const { db, calls } = database(
      undefined,
      {},
      {
        competitor_captures: { id: 'cap-1' },
        competitor_subscriptions: { id: 'sub-1' }
      }
    )
    mocks.createClient.mockResolvedValue(db)
    mocks.trackDomain.mockResolvedValue({
      error:
        'Tracking a.example, but we could not ask for their emails yet. Click Track again to retry.'
    })
    expect(await followRival({}, form({ domain: 'A.example' }))).toEqual({
      message: 'Following a.example. We will try to read its emails again soon.'
    })
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/setup')
    expect(calls.filters).toContainEqual(['domain', 'a.example'])
    expect(calls.filters).toContainEqual(['tenant_id', 'tenant-1'])
    expect(calls.filters).toContainEqual(['active', true])
  })

  it('hides a suggested brand with the Competitors page’s action and words', async () => {
    mocks.createClient.mockResolvedValue(database().db)
    const capture = form({ capture: '00000000-0000-4000-8000-000000000999' })
    mocks.hideBrand.mockResolvedValue({})
    expect(await hideRival({}, capture)).toEqual({
      message: 'Hidden. GROS will not suggest it again.'
    })
    expect(mocks.hideBrand).toHaveBeenCalledWith({}, capture)
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/setup')
    mocks.revalidatePath.mockClear()
    mocks.hideBrand.mockResolvedValue({
      error: 'That brand is no longer suggested. Open Competitors again.'
    })
    expect(await hideRival({}, capture)).toEqual({
      error: 'That brand is no longer suggested here. Open setup again.'
    })
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
  })

  it('skips Rivals with the owner’s mark', async () => {
    const { db, calls } = database()
    mocks.createClient.mockResolvedValue(db)
    expect(await redirected(skipRivals())).toBe('/setup')
    expect(calls.rpc).toEqual([
      ['save_onboarding_step', { t: 'tenant-1', step: 'rivals' }]
    ])
  })

  it('finishes only when every step is done, then says where to start', async () => {
    const records = {
      domain: 'cedarlane.example',
      confirmedSite: 'cedarlane.example',
      klaviyoWorking: true,
      offersSet: true,
      footerChosen: true,
      confirmed: confirmedSteps,
      following: 0,
      rivalsSkipped: false,
      finished: false
    }
    const { db, calls } = database()
    mocks.createClient.mockResolvedValue(db)
    mocks.setupReadModel.mockResolvedValue({ flow: setupFlow(records) })
    expect(await finishSetup()).toEqual({
      error: 'Finish the Rivals step first.'
    })
    expect(calls.rpc).toEqual([])
    mocks.setupReadModel.mockResolvedValue({
      flow: setupFlow({ ...records, rivalsSkipped: true })
    })
    expect(await redirected(finishSetup())).toBe('/setup?step=ready')
    expect(calls.rpc).toEqual([
      ['save_onboarding_step', { t: 'tenant-1', step: 'finish' }]
    ])
    mocks.createClient.mockResolvedValue(
      database({
        data: null,
        error: { code: 'PT409', details: 'klaviyo' }
      }).db
    )
    expect(await finishSetup()).toEqual({
      error: 'Finish the Connect step first.'
    })
    mocks.createClient.mockResolvedValue(
      database({ data: null, error: { code: 'PT409', details: 'odd' } }).db
    )
    expect(await finishSetup()).toEqual({ error: 'Finish every step first.' })
    mocks.setupReadModel.mockResolvedValue({ flow: null })
    expect(await finishSetup()).toEqual({
      error: 'We could not read your setup. Try again in a minute.'
    })
  })
})
