import {
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  db: vi.fn(),
  check: vi.fn(),
  choose: vi.fn(),
  close: vi.fn()
}))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: mocks.context
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.db }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('./read', async (original) => ({
  ...(await original<typeof import('./read')>()),
  checkJourney: mocks.check
}))

import { klaviyoClient } from '@/lib/providers/klaviyo/client'
import { recordedFlowsTransport } from '@/lib/providers/klaviyo/recorded-flows'
import { checkSignal, chooseDesignPack, chooseDesigns } from './actions'
import { stages } from './map'
import { PackScreen } from './pack-screen'
import { chosenPack } from './pack-store'
import { packKeys, packOf, packs } from './packs'
import { flowHref } from './parts'
import { readJourney, type JourneyView } from './read'
import { flowKinds, flowStepSchema, messagesOf, recipes } from './recipes'
import { flowStepBrief, keepsLeadArtwork } from './step'
import { sampleEmails, sampleTexts } from './template-samples'
import { templateFor, templateOf, templates } from './templates'
import { templateNext, type TemplateNext } from './template-next'
import { TemplatesModal } from './templates-modal'

const tenant = '00000000-0000-4000-8000-000000000101'
const owner = { kind: 'client', tenantId: tenant, tenantRole: 'owner' }
const now = new Date('2026-12-27T12:00:00Z')
const client = klaviyoClient(`pk_${'0'.repeat(34)}`, {
  transport: recordedFlowsTransport(() => now),
  maxWaits: 0
})
const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
  vi.stubEnv('AUTH_MODE', 'supabase')
  mocks.context.mockResolvedValue(owner)
})
afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

describe('design packs (FLOW-105)', () => {
  it('has every pack the database accepts, once', () => {
    expect(packs.map((p) => p.key)).toEqual([...packKeys])
    expect(packOf('made up')).toBeNull()
  })

  it('tells the owner’s Claude the look a flow was built with', () => {
    const step = {
      flow: tenant,
      kind: 'cart',
      position: 1,
      of: 2,
      waitHours: 1
    }
    const lead = {
      id: 'p',
      title: 'Mat',
      url: 'https://s.example/p',
      price: ''
    }
    const brief = (over: object) =>
      flowStepBrief(flowStepSchema.parse({ ...step, ...over }), lead as never)
    expect(brief({ pack: 'bold' }).design_pack).toMatchObject({
      name: 'Bold',
      guide: expect.stringContaining('Dark ground')
    })
    // Flows built before the choice, and an unknown pack, keep working.
    expect(brief({}).design_pack).toBeNull()
    expect(brief({ pack: null }).design_pack).toBeNull()
    expect(brief({ pack: 'retired' }).design_pack).toBeNull()
  })

  it('does not ask a small-picture look for the reference’s large one', () => {
    const step = (pack: string | null) =>
      flowStepSchema.parse({
        flow: tenant,
        kind: 'cart',
        position: 1,
        of: 2,
        waitHours: 1,
        pack
      })
    const reference = { leadArtwork: true }
    expect(keepsLeadArtwork(step('personal'), reference)).toBe(false)
    expect(keepsLeadArtwork(step('bold'), reference)).toBe(true)
    expect(keepsLeadArtwork(step(null), reference)).toBe(true)
    expect(keepsLeadArtwork(null, reference)).toBe(true)
    expect(keepsLeadArtwork(step('bold'), { leadArtwork: false })).toBe(false)
  })

  const real = (n: number, name: string, emails: number) => ({
    id: `00000000-0000-4000-8000-00000000000${n}`,
    name,
    note: 'Skincare',
    published: true,
    emails: Array.from({ length: emails }, (_, i) => ({
      id: `${n}-${i}`,
      title: `${name} ${i + 1}`,
      thumb: `https://x.example/${n}-${i}.jpg`,
      htmlPreview: null,
      emailType: 'welcome',
      role: 'first',
      quality: 5,
      forCampaign: true
    }))
  })
  const option = (name: RegExp) =>
    within(screen.getByRole('group', { name: 'Design packs' })).getByRole(
      'button',
      { name }
    )
  const opened = () => screen.queryAllByRole('button', { name: /^Open: / })
  const use = () => screen.queryByRole('button', { name: /^Use this pack/ })

  it('opens on the store’s own pack with every email, and no way off to Flows', () => {
    const [soft, loud] = [real(1, 'Soft', 13), real(2, 'Loud', 4)]
    render(
      <PackScreen
        chosen={null}
        designs={[loud, soft]}
        mine={soft}
        failed={false}
        owner
        store="Acme"
      />
    )
    expect(screen.getByRole('heading', { name: 'Soft' })).toBeVisible()
    expect(opened()).toHaveLength(13)
    expect(use()).toBeNull()
    expect(screen.queryByRole('link', { name: /flows/i })).toBeNull()

    // Another pack shows at once, and only Use this pack changes to it.
    fireEvent.click(option(/^Loud/))
    expect(opened()).toHaveLength(4)
    expect(use()).toHaveAccessibleName('Use this pack: Loud')
    fireEvent.click(option(/^Bold/))
    expect(opened()).toHaveLength(0)
    expect(use()).toHaveAccessibleName('Use this pack: Bold')
    fireEvent.click(option(/^Soft/))
    expect(opened()).toHaveLength(13)
  })

  it('keeps a chosen pack that is hidden since, and says when it is empty', () => {
    render(
      <PackScreen
        chosen={null}
        designs={[real(2, 'Loud', 4)]}
        mine={{ ...real(1, 'Soft', 0), published: false }}
        failed={false}
        owner
        store="Acme"
      />
    )
    expect(screen.getByRole('heading', { name: 'Soft' })).toBeVisible()
    expect(screen.getByText(/has no emails right now/)).toBeVisible()
  })

  it('opens the pack an old link asks for, and its own for an unknown one', () => {
    const [soft, loud] = [real(1, 'Soft', 2), real(2, 'Loud', 4)]
    const page = (start: string) => (
      <PackScreen
        chosen={null}
        designs={[soft, loud]}
        mine={soft}
        start={start}
        failed={false}
        owner
        store="Acme"
      />
    )
    render(page(loud.id))
    expect(screen.getByRole('heading', { name: 'Loud' })).toBeVisible()
    cleanup()
    render(page('gone'))
    expect(screen.getByRole('heading', { name: 'Soft' })).toBeVisible()
  })

  it('asks for a choice, then shows it as the owner’s own', () => {
    render(<PackScreen chosen={null} failed={false} owner store="Acme" />)
    expect(screen.getByText(/feels like your brand/)).toBeVisible()
    expect(use()).toHaveAccessibleName('Use this pack: Clean')
    cleanup()
    render(
      <PackScreen chosen={packOf('bold')} failed={false} owner store="Acme" />
    )
    expect(screen.getByRole('heading', { name: 'Bold' })).toBeVisible()
    expect(screen.queryByText(/feels like your brand/)).toBeNull()
    expect(use()).toBeNull()
  })

  it('offers no choice to staff, or when the choice could not be read', () => {
    render(
      <PackScreen chosen={null} failed={false} owner={false} store="Acme" />
    )
    expect(use()).toBeNull()
    cleanup()
    render(<PackScreen chosen={null} failed owner store="Acme" />)
    expect(use()).toBeNull()
    expect(screen.getByText(/could not read your choice/)).toBeVisible()
  })

  it('reads the choice, and says when it could not', async () => {
    const db = (answer: object) => {
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => answer
      }
      return { from: () => q } as never
    }
    expect(
      await chosenPack(db({ data: { design_pack: 'clean' }, error: null }), 't')
    ).toEqual({ pack: packOf('clean'), designs: null, failed: false })
    expect(
      (await chosenPack(db({ data: null, error: null }), 't')).pack
    ).toBeNull()
    expect(
      (await chosenPack(db({ data: null, error: { code: 'x' } }), 't')).failed
    ).toBe(true)
  })

  it('saves the owner’s choice through the owner-only command', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: null })
    mocks.db.mockResolvedValue({ rpc })
    expect((await chooseDesignPack({}, form({ pack: 'bold' }))).message).toBe(
      'Flows you build from now on use Bold.'
    )
    expect(rpc).toHaveBeenCalledWith('set_journey_design_pack', {
      t: tenant,
      pack: 'bold'
    })
    rpc.mockClear()
    expect((await chooseDesignPack({}, form({ pack: 'x' }))).error).toBe(
      'Reload the page and try again.'
    )
    mocks.context.mockResolvedValueOnce({ ...owner, tenantRole: 'staff' })
    expect((await chooseDesignPack({}, form({ pack: 'bold' }))).error).toBe(
      'Only the workspace owner can do this.'
    )
    expect(rpc).not.toHaveBeenCalled()
  })

  it('saves a pack of real emails the same way (PACK-001)', async () => {
    const pack = '00000000-0000-4000-8000-000000000009'
    const rpc = vi.fn().mockResolvedValue({ data: null, error: null })
    mocks.db.mockResolvedValue({ rpc })
    expect((await chooseDesigns({}, form({ pack }))).message).toBeTruthy()
    expect(rpc).toHaveBeenCalledWith('choose_design_pack', { t: tenant, pack })
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'PT409' } })
    expect((await chooseDesigns({}, form({ pack }))).error).toMatch(
      /no longer offered/
    )
    rpc.mockClear()
    expect((await chooseDesigns({}, form({ pack: 'x' }))).error).toBeTruthy()
    mocks.context.mockResolvedValueOnce({ ...owner, tenantRole: 'staff' })
    expect((await chooseDesigns({}, form({ pack }))).error).toBe(
      'Only the workspace owner can do this.'
    )
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('flow templates (FLOW-105)', () => {
  const ready = async (): Promise<JourneyView> => ({
    state: 'ready',
    sample: false,
    journey: await readJourney(client, now)
  })
  const cart = templates.find((t) => t.kind === 'cart')!
  const context = (view: JourneyView, request: string | null = 'key') => ({
    view,
    flows: [],
    buildOn: true,
    request
  })

  it('belongs to a place on the journey, and shows the real recipe', () => {
    const slots = stages.flatMap((s) => s.slots.map((x) => x.key))
    for (const t of templates) expect(slots).toContain(t.slot)
    expect(new Set(templates.map((t) => t.key)).size).toBe(templates.length)
    expect(cart.messages).toHaveLength(recipes.cart.steps.length)
    expect(cart.messages.map((m) => m.at)).toEqual(['1 hour', 'Day 1'])
    // Where GROS can build, the journey offers that one.
    expect(templateFor('cart')).toBe(cart)
    // FLOW-108: every recipe is a template an owner can start.
    for (const kind of flowKinds) {
      expect(templateFor(recipes[kind].slot)?.kind).toBe(kind)
      expect(
        stages.flatMap((s) => s.slots).find((x) => x.key === recipes[kind].slot)
      ).toMatchObject({
        name: recipes[kind].name,
        signal: recipes[kind].starts
      })
    }
  })

  it('offers Build only where Build works', async () => {
    const view = await ready()
    expect(templateNext(cart, context(view))).toEqual({
      do: 'build',
      request: 'key'
    })
    // Never an empty card: someone else, the switch off, a read with holes.
    expect(templateNext(cart, context(view, null))).toEqual({
      do: 'wait',
      why: 'The owner can build it'
    })
    expect(
      templateNext(cart, { ...context(view, null), buildOn: false }).do
    ).toBe('later')
    expect(templateNext(cart, context({ state: 'reconnect' })).do).toBe('wait')
    expect(
      templateNext(cart, context({ state: 'not_connected' }))
    ).toMatchObject({ label: 'Connect Klaviyo' })
    expect(
      templateNext(cart, {
        ...context(view),
        flows: [{ id: 'f1', kind: 'cart' } as never]
      })
    ).toMatchObject({
      label: 'Open your flow',
      href: '/journey/built/f1'
    })
  })

  it('has a version with texts, and one flow of a kind (FLOW-115)', async () => {
    const view = await ready()
    const texts = templates.filter((t) => t.texts)
    expect(texts.map((t) => [t.key, t.messages.map((m) => m.at)])).toEqual([
      ['welcome-text', ['Now', '10 min', 'Day 2', 'Day 5']],
      ['checkout-text', ['30 min', '3 hours', 'Day 1']],
      ['cart-text', ['1 hour', '4 hours', 'Day 1']],
      ['again-text', ['Day 30', 'Day 33', 'Day 37']],
      ['substart-text', ['Day 1', 'Day 5', 'Day 27']],
      ['subfailed-text', ['Now', 'Day 1', 'Day 3', 'Day 5']],
      ['winback-text', ['Day 90', 'Day 97', 'Day 104']]
    ])
    const withTexts = texts.find((t) => t.kind === 'cart')!
    expect(withTexts.messages.map((m) => m.channel)).toEqual([
      'email',
      'text',
      'email'
    ])
    expect(templateNext(withTexts, context(view))).toMatchObject({
      do: 'build'
    })
    const has = (over: object) => ({
      ...context(view),
      flows: [{ id: 'f1', kind: 'cart', ...over } as never]
    })
    expect(templateNext(withTexts, has({}))).toEqual({
      do: 'wait',
      why: 'Built with emails only'
    })
    expect(templateNext(cart, has({ withTexts: true }))).toEqual({
      do: 'wait',
      why: 'Built with texts'
    })
    expect(templateNext(withTexts, has({ withTexts: true }))).toMatchObject({
      label: 'Open your flow'
    })
  })

  it('has one flow of a kind, also from an admin’s template', async () => {
    const view = await ready()
    const own = 'own-6f9619ff-8b86-4d01-b42d-00cf4fc964ff'
    const mine = { ...cart, key: own, revision: 1 }
    const has = (over: object = {}) => ({
      ...context(view),
      flows: [{ id: 'f1', kind: 'cart', ...over } as never]
    })
    expect(templateNext(mine, context(view))).toMatchObject({ do: 'build' })
    const other = { do: 'open', have: 'You have a flow like this' }
    expect(templateNext(mine, has())).toMatchObject(other)
    expect(templateNext(cart, has({ template: own }))).toMatchObject(other)
    expect(templateNext(mine, has({ template: own }))).toMatchObject({
      do: 'open',
      have: 'You made this one'
    })
  })

  it('never offers a flow the store has, or cannot start', async () => {
    const view = await ready()
    if (view.state !== 'ready') throw new Error('not ready')
    const slot = view.journey.stages
      .flatMap((s) => s.slots)
      .find((s) => s.key === 'cart')!
    slot.state = 'missing'
    expect(templateNext(cart, context(view))).toMatchObject({
      label: 'Connect',
      href: '/journey/setup?signal=cart'
    })
    // One shown elsewhere that starts the same way counts too (FLOW-112).
    slot.beside = [{ id: 'Flw8' } as never]
    expect(templateNext(cart, context(view))).toMatchObject({
      label: 'Open your flow',
      href: '/journey/Flw8'
    })
    slot.flows = [{ id: 'Flw9' } as never]
    expect(templateNext(cart, context(view))).toMatchObject({
      label: 'Open your flow',
      href: '/journey/Flw9'
    })
  })

  const library = (chosen = 'all', next: TemplateNext = { do: 'later' }) => (
    <TemplatesModal
      chosen={chosen}
      templates={templates}
      next={Object.fromEntries(templates.map((t) => [t.key, next]))}
      notes={{ cart: 'Good to know' }}
      choose={mocks.choose}
      close={mocks.close}
    />
  )
  const names = () =>
    screen
      .queryAllByRole('button', { name: /^See template: / })
      .map((b) => b.getAttribute('aria-label')!.slice(14))

  it('is a window: one kind at a time, each template opening in it (FLOW-ONE-001)', () => {
    render(library())
    expect(names()).toHaveLength(templates.length)
    fireEvent.click(screen.getByRole('button', { name: 'Cart' }))
    expect(names()).toEqual([cart.name, 'Cart, email and text'])
    expect(screen.getByRole('button', { name: 'Cart' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    fireEvent.click(
      screen.getByRole('button', { name: `See template: ${cart.name}` })
    )
    expect(mocks.choose).toHaveBeenCalledWith('cart')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(mocks.close).toHaveBeenCalledOnce()
    expect(templateOf('cart')).toBe(cart)
    expect(templateOf('made-up')).toBeNull()
  })

  it('searches every kind, by name and by what a message says (FLOW-LIB-002)', () => {
    render(library())
    fireEvent.click(screen.getByRole('button', { name: 'Cart' }))
    const search = (value: string) =>
      fireEvent.change(
        screen.getByRole('searchbox', { name: 'Search templates' }),
        { target: { value } }
      )
    search('  PAYMENT failed ')
    expect(names()).toEqual([
      'Subscription, payment failed',
      'Payment failed, emails and texts'
    ])
    // The kind the owner was on does not hide what matches.
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    search('how it all started')
    expect(names()).toEqual([
      'Welcome, brand story',
      'Welcome, emails and texts'
    ])
    search('zebra')
    expect(names()).toEqual([])
    expect(screen.getByText('No template matches “zebra”')).toBeVisible()
    search('')
    expect(names()).toHaveLength(2)
  })

  it('has an example of GROS for every message, and no picture (FLOW-LIB-001)', () => {
    for (const kind of flowKinds) {
      expect(sampleEmails[kind]).toHaveLength(recipes[kind].steps.length)
      recipes[kind].steps.forEach((step, i) =>
        expect(sampleEmails[kind][i]!.products?.length).toBe(step.products)
      )
      expect(sampleTexts[kind]?.length ?? 0).toBe(
        messagesOf(kind, true).filter((m) => m.channel === 'text').length
      )
    }
    // No store's own email, and nothing a store did not say.
    expect(JSON.stringify([sampleEmails, sampleTexts])).not.toMatch(
      /https?:|[%$€£]|\d/
    )
    const { container } = render(library())
    expect(container.querySelectorAll('img, iframe')).toHaveLength(0)
  })

  it('opens one template: its messages, and Use this template', () => {
    const { rerender } = render(
      library('cart-text', { do: 'build', request: 'key' })
    )
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(3)
    expect(screen.getByText('Still thinking it over?')).toBeVisible()
    expect(
      screen.getByText('Starts when someone adds to cart.', { exact: false })
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: /^Use this template/ })
    ).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Back to templates' }))
    expect(mocks.choose).toHaveBeenCalledWith(null)
    const theirs = {
      do: 'open' as const,
      label: 'Open your flow',
      href: flowHref('Flw9'),
      have: 'You have this flow'
    }
    rerender(library('welcome', theirs))
    expect(
      screen.queryByRole('button', { name: /^Use this template/ })
    ).toBeNull()
    expect(screen.getByText('You have this flow')).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'Open your flow' })
    ).toHaveAttribute('href', '/journey/Flw9')
    // What the owner should know before a second one is made.
    rerender(library('cart', { do: 'build', request: 'key' }))
    expect(screen.getByText('Good to know')).toBeVisible()
  })
})

describe('Check now (FLOW-105)', () => {
  const click = (signal: string) => checkSignal({}, form({ signal }))
  it('says plainly whether the signal reached Klaviyo', async () => {
    mocks.check.mockResolvedValue({
      state: 'ready',
      sample: false,
      journey: await readJourney(client, now)
    })
    expect((await click('cart')).message).toBe(
      '“Adds to cart” reaches Klaviyo now.'
    )
    expect((await click('delivered')).error).toContain('Not in Klaviyo yet')
    expect((await click('nonsense')).error).toContain('Reload')
  })
  it('does not call an event that never came arriving', async () => {
    const journey = await readJourney(client, now)
    journey.signals.find((s) => s.key === 'cart')!.state = 'quiet'
    const say = async (last: string | null) => {
      journey.signals.find((s) => s.key === 'cart')!.last = last
      mocks.check.mockResolvedValue({ state: 'ready', sample: false, journey })
      return (await click('cart')).message
    }
    expect(await say(null)).toContain('none has arrived yet')
    expect(await say('2026-10-01T00:00:00Z')).toContain('last 30 days')
  })
  it('never calls a failed read missing, and gives its reason', async () => {
    const reason = 'Klaviyo asked GROS to slow down. Try again in a minute.'
    mocks.check.mockResolvedValue({ state: 'unavailable', reason })
    expect((await click('cart')).error).toBe(reason)
    mocks.check.mockResolvedValue({ state: 'reconnect' })
    expect((await click('cart')).error).toContain('Connect it again')
  })
})
