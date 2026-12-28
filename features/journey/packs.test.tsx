import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  db: vi.fn(),
  check: vi.fn()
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
import { checkSignal, chooseDesignPack } from './actions'
import { stages } from './map'
import { PackScreen } from './pack-screen'
import { chosenPack } from './pack-store'
import { packKeys, packOf, packs } from './packs'
import { readJourney, type JourneyView } from './read'
import { flowStepSchema, recipes } from './recipes'
import { flowStepBrief } from './step'
import { templateFor, templates } from './templates'
import { templateNext, TemplatesScreen } from './templates-screen'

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

  it('asks for a choice, then shows it as the owner’s own', () => {
    render(<PackScreen chosen={null} failed={false} owner store="Acme" />)
    expect(screen.getAllByRole('button')).toHaveLength(packs.length)
    cleanup()
    render(
      <PackScreen chosen={packOf('bold')} failed={false} owner store="Acme" />
    )
    expect(
      screen.getByRole('heading', { name: 'Your style is Bold' })
    ).toBeVisible()
    expect(screen.getAllByText('Your pack')).toHaveLength(1)
    expect(screen.getAllByRole('button')).toHaveLength(packs.length - 1)
  })

  it('offers no choice to staff, or when the choice could not be read', () => {
    render(
      <PackScreen chosen={null} failed={false} owner={false} store="Acme" />
    )
    expect(screen.queryByRole('button')).toBeNull()
    cleanup()
    render(<PackScreen chosen={null} failed owner store="Acme" />)
    expect(screen.queryByRole('button')).toBeNull()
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
    ).toEqual({ pack: packOf('clean'), failed: false })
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
  })

  it('offers Build only where Build works', async () => {
    const view = await ready()
    expect(templateNext(cart, context(view))).toEqual({
      do: 'build',
      request: 'key'
    })
    for (const t of templates.filter((x) => !x.kind))
      expect(templateNext(t, context(view)).do).toBe('later')
    // The switch is off, or the person is not the owner.
    expect(templateNext(cart, context(view, null)).do).toBe('nothing')
    expect(
      templateNext(cart, context({ state: 'not_connected' }))
    ).toMatchObject({ label: 'Connect Klaviyo' })
    expect(
      templateNext(cart, {
        ...context(view),
        flows: [{ id: 'f1', kind: 'cart' } as never]
      })
    ).toMatchObject({ label: 'Open', href: '/journey/built/f1' })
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
    slot.flows = [{ id: 'Flw9' } as never]
    expect(templateNext(cart, context(view))).toMatchObject({
      label: 'See flow',
      href: '/journey/Flw9'
    })
  })

  it('shows one kind at a time', () => {
    render(
      <TemplatesScreen
        group="cart"
        pack={null}
        next={() => ({ do: 'later' })}
      />
    )
    expect(screen.getAllByRole('heading')).toHaveLength(2)
    expect(screen.getByRole('link', { name: 'Cart' })).toHaveAttribute(
      'aria-current',
      'true'
    )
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
  it('never calls a failed read missing', async () => {
    mocks.check.mockResolvedValue({ state: 'unavailable' })
    expect((await click('cart')).error).toContain('could not be read')
  })
})
