import {
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('./actions', () => ({ buildFlow: vi.fn() }))
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useSearchParams: () => useAddressParams()
}))

import { klaviyoClient } from '@/lib/providers/klaviyo/client'
import { recordedFlowsTransport } from '@/lib/providers/klaviyo/recorded-flows'
import type { BuiltFlow } from './built'
import { flowGroups, templateNotes } from './flow-types'
import { FlowsTop } from './flows-browser'
import type { JourneyPeople } from './people'
import { readJourney, type JourneyRead } from './read'
import { flowsOf, goTo, showFlows, useAddressParams } from './testing'

const now = new Date('2026-12-27T12:00:00Z')
const client = klaviyoClient(`pk_${'0'.repeat(34)}`, {
  transport: recordedFlowsTransport(() => now),
  maxWaits: 0
})
const read = () => readJourney(client, now)
/** The store with every event arriving and not one flow. */
const bare = async (over: Partial<JourneyRead> = {}): Promise<JourneyRead> => {
  const journey = await read()
  return {
    ...journey,
    complete: true,
    other: [],
    unread: [],
    afterOrder: [],
    stages: journey.stages.map((s) => ({
      ...s,
      slots: s.slots.map((slot) => ({
        ...slot,
        flows: [],
        beside: [],
        state: slot.signal ? 'arriving' : null
      }))
    })),
    ...over
  }
}
const map = () =>
  within(screen.getByRole('group', { name: 'Customer journey' }))
const group = (name: RegExp) => map().getByRole('button', { name })
const rows = () =>
  screen
    .queryAllByRole('link', { name: /^See flow/ })
    .map((a) => a.getAttribute('aria-label')!.slice(9))

beforeEach(() => {
  goTo()
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
})
afterEach(cleanup)

describe('Flows on one page (FLOW-ONE-001)', () => {
  it('says how many flows are built, in all and for each group', async () => {
    showFlows(await read())
    expect(
      screen.getByRole('heading', { level: 1, name: '6 of 22 flows built' })
    ).toBeVisible()
    expect(group(/^Abandoners/)).toHaveTextContent('1 of 5 built')
    expect(group(/^Subscribers/)).toHaveTextContent('0 of 6 built')
    // Every kind of flow has a tile: built, on another flow, or missing.
    expect(
      map().getByRole('button', { name: 'Left checkout, live' })
    ).toBeVisible()
    expect(
      map().getByRole('button', {
        name: 'Second order thank you, shared, in another flow of yours'
      })
    ).toBeVisible()
    expect(map().getByRole('button', { name: 'Win back, draft' })).toBeVisible()
    // What never reached Klaviyo has to be connected first.
    expect(
      map().getByRole('link', { name: 'Connect: Back in stock' })
    ).toHaveAttribute('href', '/journey/setup?signal=backInStock')
  })

  it('says a flow GROS built is live wherever Klaviyo has it, and lists its drafts', async () => {
    const journey = await bare({
      unread: [{ id: 'FlwNew', name: 'Mine', status: 'live' }]
    })
    const mine = {
      id: 'one',
      kind: 'cart',
      name: 'Left a cart',
      emails: [],
      ready: 0,
      save: { state: 'saved', klaviyoFlow: 'FlwNew' }
    } as unknown as BuiltFlow
    const waiting = { ...mine, id: 'two', save: null }
    const cart = flowGroups(journey, [mine, waiting])
      .flatMap((g) => g.types)
      .find((t) => t.key === 'cart')
    expect(cart).toMatchObject({
      state: 'live',
      list: 'live',
      flows: ['FlwNew', 'two']
    })
  })

  it('never marks a kind as on when the flow that shares it is off', async () => {
    const journey = await bare()
    const off = { id: 'FlwOff', name: 'Off', status: 'draft', channels: [] }
    for (const s of journey.stages)
      for (const slot of s.slots)
        if (slot.key === 'second') slot.beside = [off as never]
    showFlows(journey)
    const tile = map().getByRole('button', {
      name: 'Second order thank you, shared, in another flow of yours that is not on'
    })
    expect(tile.querySelector('[data-mark]')).toHaveAttribute(
      'data-mark',
      'draft'
    )
  })

  it('offers to build only to who can, and warns on both templates', async () => {
    const journey = await bare({
      other: [
        { id: 'FlwW', name: 'Welcome series', status: 'live', channels: [] }
      ]
    })
    showFlows(journey, { canBuild: false })
    expect(map().queryByRole('button', { name: /^Build it/ })).toBeNull()
    expect(
      map().getByRole('button', { name: 'See template: Left a cart' })
    ).toBeVisible()
    const notes = templateNotes(journey, [])
    expect(notes.welcome).toContain('Welcome series')
    expect(notes['welcome-text']).toBe(notes.welcome)
  })

  it('opens the template of a missing flow', async () => {
    showFlows(await read())
    fireEvent.click(
      map().getByRole('button', { name: 'Build it: Left a cart' })
    )
    expect(window.location.search).toBe('?add=cart')
  })

  it('shows one group, or one kind of flow, in the list below', async () => {
    showFlows(await read())
    expect(rows()).toHaveLength(3)
    fireEvent.click(group(/^Abandoners/))
    expect(
      screen.getByRole('heading', { name: 'Flows for abandoners' })
    ).toBeVisible()
    expect(rows()).toEqual(['Checkout reminder (Jan)'])
    // A tile opens the list its flow is in.
    fireEvent.click(map().getByRole('button', { name: 'Win back, draft' }))
    expect(screen.getByRole('heading', { name: 'Win back' })).toBeVisible()
    expect(rows()).toEqual(['comeback test'])
    expect(window.location.search).toBe('?type=winBack&show=draft')
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }))
    fireEvent.click(screen.getByRole('button', { name: /^Live/ }))
    expect(rows()).toHaveLength(3)
    expect(window.location.search).toBe('')
  })

  it('a click on the journey clears a search, which looks everywhere', async () => {
    showFlows(await read())
    const box = () => screen.getByRole('searchbox', { name: 'Search flows' })
    fireEvent.change(box(), { target: { value: 'checkout' } })
    fireEvent.blur(box())
    expect(window.location.search).toBe('?find=checkout')
    expect(rows()).toEqual(['Checkout reminder (Jan)'])
    fireEvent.click(group(/^First-time buyers/))
    expect(box()).toHaveValue('')
    expect(rows()).toEqual(['Post purchase v3'])
  })

  it('keeps the numbers shut until their icon is clicked', async () => {
    const journey = await read()
    render(
      <>
        <FlowsTop range={30} needsSetup templates={[]} next={{}} />
        {flowsOf(journey)}
      </>
    )
    expect(screen.queryByRole('region', { name: 'Numbers' })).toBeNull()
    const icon = screen.getByRole('button', { name: 'Numbers' })
    fireEvent.click(icon)
    expect(screen.getByRole('region', { name: 'Numbers' })).toBeVisible()
    expect(icon).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: '30 days' })).toHaveAttribute(
      'aria-current',
      'true'
    )
    // The days keep them open.
    expect(screen.getByRole('link', { name: '7 days' })).toHaveAttribute(
      'href',
      '/journey?numbers=open&days=7'
    )
    fireEvent.click(icon)
    expect(screen.queryByRole('region', { name: 'Numbers' })).toBeNull()
  })

  it('opens the templates over the page, and leads to design pack and setup', async () => {
    render(<FlowsTop range={null} needsSetup templates={[]} next={{}} />)
    expect(screen.queryByRole('link', { name: '7 days' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Design pack' })).toHaveAttribute(
      'href',
      '/journey/design'
    )
    expect(
      screen.getByRole('link', { name: /^Setup\s*, needs you$/ })
    ).toHaveAttribute('href', '/journey/setup')
    fireEvent.click(screen.getByRole('button', { name: 'Add new flow' }))
    const dialog = await screen.findByRole(
      'dialog',
      { name: 'Add new flow' },
      { timeout: 10_000 }
    )
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(window.location.search).toBe('')
  })

  it('never calls a flow missing while flows are unread', async () => {
    showFlows(await bare({ complete: false }))
    expect(
      screen.getByRole('heading', { name: '0 of 22 flows found' })
    ).toBeVisible()
    expect(screen.queryByRole('button', { name: /^Build it/ })).toBeNull()
    expect(
      map().getByRole('button', { name: 'Not found yet: Left a cart' })
    ).toBeVisible()
  })

  it('CAMP-NEXT-001: asks for the cross-sell until a live flow does it', async () => {
    const pair = { bought: 'Day Cream', show: 'Night Oil' }
    const words = 'Bought Day Cream: show Night Oil to new buyers'
    const journey = await bare()
    // With no next order flow at all, that one is the place for it.
    expect(templateNotes(journey, [], pair)).toMatchObject({ again: words })
    const first = journey.stages.find((s) => s.key === 'first')!
    first.slots.find((s) => s.key === 'again')!.flows = [
      { id: 'x', name: 'x', status: 'live', channels: [] }
    ]
    const types = (j: JourneyRead) =>
      flowGroups(j, [], pair).find((g) => g.key === 'first')!
    expect(types(journey)).toMatchObject({ built: 1, all: 5 })
    expect(types(journey).types.at(-1)).toMatchObject({
      key: 'crossSell',
      note: words
    })
    expect(
      types({ ...journey, afterOrder: ['Meet Night Oil'] }).types
    ).toHaveLength(5)
  })
})

describe('the people on the journey (FLOW-112)', () => {
  const people: JourneyPeople = {
    signedUp: 2410,
    left: 640,
    first: 1100,
    repeat: 0,
    subscribers: null,
    best: 95,
    leaving: 520,
    lost: 1900
  }

  it('shows them in the circles, and what is counted', async () => {
    showFlows(await read(), { people })
    expect(group(/^640 people,\s*Abandoners/)).toHaveAttribute(
      'title',
      'Left a cart or checkout in the last 30 days, no order since'
    )
    expect(group(/^0 people,\s*Repeat buyers/)).toBeVisible()
    // Not counted: no number of flows that looks like one of people.
    expect(group(/^Subscribers/)).not.toHaveTextContent(/^\d/)
  })

  it('never shows a number of flows as people', async () => {
    const journey = await read()
    const view = showFlows(journey, { counting: true })
    for (const name of journey.stages.map((s) => s.name))
      expect(group(new RegExp(`^${name}`)).querySelector('svg')).not.toBeNull()
    expect(screen.getByText(/^Counting your customers/)).toBeVisible()
    view.rerender(flowsOf(journey, { uncounted: 'Why not' }))
    expect(screen.getByText('Why not')).toBeVisible()
  })
})
