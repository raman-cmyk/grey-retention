import { useEffect, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

import { parseContent, type PopupContent } from './content'
import type { PanelProps } from './panel'
import { OfferPanel } from './panel-offer'
import { RulesPanel, type Addresses } from './panel-rules'
import { fromView, inView, type Visitor } from './visitors'

afterEach(() => {
  cleanup()
  refresh.mockClear()
})

const a = {
  id: '00000000-0000-4000-8000-000000000001',
  code: 'WELCOME10',
  percent: 10,
  expiresAt: null
}
const b = {
  id: '00000000-0000-4000-8000-000000000002',
  code: 'BIG15',
  percent: 15,
  expiresAt: null
}
const offerA = { mode: 'code', codeId: a.id, code: a.code, percent: 10 }
const offerB = { mode: 'code', codeId: b.id, code: b.code, percent: 15 }
const news = { id: 'LstNews', name: 'Newsletter', optIn: 'double' as const }

const baseView = {
  template: { compiled: { layout: 'classic', boundSlots: [] } },
  codes: [a, b],
  offers: [],
  newVisitor: { state: 'offer', offer: offerA },
  groups: [],
  lists: [news],
  listsAreSample: false,
  listsError: null,
  listsPartial: false
}

let draft: PopupContent
let addresses: Addresses
const changed = vi.fn()

function Harness({
  part,
  content,
  view = {},
  visitor = null,
  readOnly = false
}: {
  part: 'offer' | 'rules'
  content: Record<string, unknown>
  view?: Record<string, unknown>
  visitor?: Visitor | null
  readOnly?: boolean
}) {
  const [now, setNow] = useState(() => parseContent(content).content)
  const [typed, setTyped] = useState<Addresses>({
    origins: now.origins.join('\n'),
    include: now.display.include.join('\n'),
    exclude: now.display.exclude.join('\n')
  })
  // What the latest render holds, for the checks below.
  useEffect(() => {
    draft = now
    addresses = typed
  }, [now, typed])
  const changeDraft = (next: PopupContent) => {
    changed(next)
    setNow(next)
  }
  const change = (next: PopupContent) =>
    changeDraft(fromView(now, visitor, next))
  const props = {
    view: { ...baseView, ...view },
    draft: now,
    changeDraft,
    content: inView(now, visitor),
    change,
    setValue: (slot: string, value: string) =>
      change({ ...now, values: { ...now.values, [slot]: value } }),
    source: () => 'Edited by you',
    readOnly,
    step: 'signup',
    steps: [],
    goToStep: () => {},
    visitor
  } as unknown as PanelProps
  return part === 'offer' ? (
    <OfferPanel {...props} offerTest={<p>Test place</p>} />
  ) : (
    <RulesPanel
      {...props}
      addresses={typed}
      changeAddresses={(next) => setTyped({ ...typed, ...next })}
    />
  )
}
const show = (props: Parameters<typeof Harness>[0]) => {
  changed.mockClear()
  return render(<Harness {...props} />)
}
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('the Offer part', () => {
  it('changes the offer and leaves a place for the offer test', () => {
    show({ part: 'offer', content: { offer: offerA } })
    expect(screen.getByRole('radio', { name: /WELCOME10/ })).toBeChecked()
    expect(screen.getByText('Test place')).toBeVisible()
    fireEvent.click(screen.getByRole('radio', { name: /BIG15/ }))
    expect(draft.offer).toEqual({ ...offerB, picked: true })
    fireEvent.click(screen.getByRole('radio', { name: /No offer/ }))
    expect(draft.offer.mode).toBe('none')
    expect(screen.queryByLabelText('How visitors get the code')).toBeNull()
  })
  it('does not count choosing the current offer as a change', () => {
    show({ part: 'offer', content: { offer: offerA } })
    fireEvent.click(screen.getByRole('radio', { name: /WELCOME10/ }))
    expect(changed).not.toHaveBeenCalled()
  })
  it('keeps an ended offer in sight and says to choose another', () => {
    show({ part: 'offer', content: { offer: offerB }, view: { codes: [a] } })
    const ended = screen.getByRole('radio', { name: /BIG15, not available/ })
    expect(ended).toBeChecked()
    expect(screen.getByRole('alert')).toHaveTextContent(/has ended/)
    fireEvent.click(ended)
    expect(changed).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('radio', { name: /WELCOME10/ }))
    expect(screen.queryByRole('radio', { name: /BIG15/ })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('says when the style cannot do without an offer', () => {
    show({
      part: 'offer',
      content: {},
      view: {
        template: {
          compiled: { layout: 'classic', boundSlots: ['offerValue'] }
        }
      }
    })
    expect(screen.getByRole('alert')).toHaveTextContent('Choose one.')
  })
  it('shows what other shoppers get, and that a picked offer is for everyone', () => {
    const groups = [{ group: 'bought', offer: offerB, over: null }]
    show({
      part: 'offer',
      content: { offer: offerA, groups },
      view: { groups }
    })
    expect(screen.getByText('Bought before')).toBeVisible()
    fireEvent.click(screen.getByRole('radio', { name: /BIG15/ }))
    expect(draft.groups).toBeUndefined()
    expect(screen.getByText('Same offer')).toBeVisible()
    fireEvent.click(screen.getByRole('radio', { name: /WELCOME10/ }))
    expect(draft.groups).toHaveLength(1)
  })
  it('lets him choose how a code arrives when only another group gets one', () => {
    show({
      part: 'offer',
      content: {
        offer: { mode: 'none' },
        groups: [{ group: 'bought', offer: offerB, over: null }]
      }
    })
    type('How visitors get the code', 'screen')
    expect(draft.success).toEqual({ showCode: true })
  })
  it('adds an offer in another tab and reads the offers when he is back', () => {
    show({ part: 'offer', content: { offer: offerA } })
    const add = screen.getByRole('link', { name: /Add an offer/ })
    expect(add).toHaveAttribute('target', '_blank')
    fireEvent(document, new Event('visibilitychange'))
    expect(refresh).not.toHaveBeenCalled()
    fireEvent.click(add)
    fireEvent(document, new Event('visibilitychange'))
    expect(refresh).toHaveBeenCalledOnce()
  })
})

describe('the Rules part', () => {
  it('lets a number be emptied and never keeps one outside its limits', () => {
    show({
      part: 'rules',
      content: { display: { mode: 'manual', delaySeconds: 17 } }
    })
    const field = screen.getByLabelText('Shows after (seconds)')
    type('Shows after (seconds)', '')
    expect(field).toHaveValue(null)
    expect(draft.display.delaySeconds).toBe(17)
    expect(screen.getByRole('alert')).toHaveTextContent('from 0 to 120')
    fireEvent.blur(field)
    expect(field).toHaveValue(17)
    type('Shows after (seconds)', '500')
    expect(draft.display.delaySeconds).toBe(17)
    fireEvent.blur(field)
    expect(draft.display.delaySeconds).toBe(120)
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('keeps every value when switching between automatic and manual', () => {
    show({
      part: 'rules',
      content: {
        display: { mode: 'manual', delaySeconds: 17, devices: 'mobile' }
      }
    })
    fireEvent.click(screen.getByRole('radio', { name: 'Automatic' }))
    // The devices count in automatic as well, so they stay in sight.
    expect(screen.getByLabelText('Devices')).toHaveValue('mobile')
    expect(screen.getByText('After 17 seconds')).toBeVisible()
    fireEvent.click(screen.getByRole('radio', { name: 'Manual' }))
    expect(screen.getByLabelText('Shows after (seconds)')).toHaveValue(17)
  })
  it('never turns the headline into one visitor’s own', () => {
    show({ part: 'rules', content: {}, visitor: 'returning' })
    fireEvent.click(screen.getByRole('radio', { name: 'Manual' }))
    expect(draft.display.mode).toBe('manual')
    expect(draft.visitors?.headings).toBeUndefined()
  })
  it('puts addresses right when he leaves the field', () => {
    show({ part: 'rules', content: {} })
    type('Hide on these pages', 'pages/a')
    fireEvent.blur(screen.getByLabelText('Hide on these pages'))
    expect(addresses.exclude).toBe('/checkout*\n/cart*\n/account*\n/pages/a')
    expect(screen.getByLabelText('Hide on these pages')).toHaveValue('/pages/a')
    const sites = 'Websites allowed to show it (one per line)'
    type(sites, 'shop.example.com')
    fireEvent.blur(screen.getByLabelText(sites))
    expect(addresses.origins).toBe('https://shop.example.com')
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('says what is wrong once he leaves the field, not while he types', () => {
    show({ part: 'rules', content: {} })
    const field = screen.getByLabelText('Privacy policy link')
    fireEvent.focus(field)
    type('Privacy policy link', 'our privacy page')
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.blur(field)
    expect(screen.getByRole('alert')).toHaveTextContent('Use a link like')
  })
  it('switches one greeting for everyone on and off, keeping his headlines', () => {
    const headings = { returning: 'Hi again' }
    show({ part: 'rules', content: { visitors: { headings } } })
    const same = screen.getByLabelText('Same words for every visitor')
    fireEvent.click(same)
    expect(draft.visitors).toEqual({ headings, same: true })
    fireEvent.click(same)
    expect(draft.visitors).toEqual({ headings })
  })
  it('says when the small button would never show', () => {
    show({
      part: 'rules',
      content: { display: { mode: 'manual', delaySeconds: 1 } }
    })
    expect(screen.queryByRole('alert')).toBeNull()
    type('Teaser', 'before')
    expect(screen.getByRole('alert')).toHaveTextContent('2 seconds or later')
    type('Teaser', 'none')
    expect(screen.queryByLabelText('Teaser text')).toBeNull()
  })
  it('changes nothing for someone who may only look', () => {
    show({ part: 'rules', content: { sms: { enabled: true } }, readOnly: true })
    for (const role of ['textbox', 'combobox', 'checkbox', 'spinbutton'])
      for (const control of screen.getAllByRole(role))
        expect(control).toBeDisabled()
  })
})

describe('the Klaviyo list', () => {
  const far = { id: 'LstOld', name: 'Old list', optIn: 'single' }
  it('names a list that is gone instead of looking empty', () => {
    show({ part: 'rules', content: { list: far } })
    expect(screen.getByLabelText('Klaviyo list')).toHaveValue('LstOld')
    expect(screen.getByRole('alert')).toHaveTextContent('no longer in Klaviyo')
    type('Klaviyo list', 'LstNews')
    expect(draft.list).toEqual(news)
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('does not call a list gone when GROS could not read them all', () => {
    show({
      part: 'rules',
      content: { list: far },
      view: { listsPartial: true }
    })
    expect(screen.queryByRole('alert')).toBeNull()
    const id = 'Not in this list? Enter its list ID from Klaviyo'
    expect(screen.getByLabelText(id)).toHaveValue('LstOld')
    type(id, 'my list')
    expect(draft.list?.id).toBe('LstOld')
    type(id, 'LstNews')
    expect(draft.list).toEqual(news)
    expect(screen.getByLabelText(id)).toHaveValue('')
  })
  it('offers to connect Klaviyo, and says why the lists cannot be read', () => {
    const first = show({
      part: 'rules',
      content: {},
      view: { listsAreSample: true }
    })
    expect(screen.getByRole('link', { name: /Connect Klaviyo/ })).toBeVisible()
    expect(screen.queryByLabelText('Klaviyo list')).toBeNull()
    first.unmount()
    show({
      part: 'rules',
      content: {},
      view: { lists: [], listsError: 'Your Klaviyo lists could not be read.' }
    })
    expect(screen.getByRole('link', { name: /Check Klaviyo/ })).toBeVisible()
    expect(screen.getByRole('alert')).toHaveTextContent('could not be read')
  })
})
