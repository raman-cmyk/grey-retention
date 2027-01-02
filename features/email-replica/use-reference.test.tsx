import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useState, type ComponentProps } from 'react'
import type { ReferenceCampaignView } from './campaign-actions'
const m = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('@/components/gros/navigation-link', () => ({
  NavigationLink: (props: ComponentProps<'a'>) => <a {...props} />
}))
import { UseReferenceDesign } from './use-reference'
import { ReferenceCampaignModal } from './campaign-modal'
const id = '00000000-0000-4000-8000-000000000001'
const base: ReferenceCampaignView = {
  sectionLocations: [],
  copyFields: [
    { position: 0, kind: 'Heading', text: 'Your everyday collection' }
  ],
  canRetryGeneration: false,
  canPullBack: false,
  notes: [],
  title: 'Your everyday collection',
  journey: null,
  hasDesignEdits: false,
  id,
  revision: 1,
  state: 'ready',
  progress: 'Your design is ready',
  error: null,
  timezone: 'America/New_York',
  edits: {
    subject: 'Your everyday collection',
    preview: 'Made for your next day',
    links: [{ from: 'https://brand.example/p', to: 'https://brand.example/p' }],
    date: '',
    time: '10:00',
    audience: 'Engaged90'
  },
  reference: {
    id,
    brand: null,
    date: null,
    title: 'Selected competitor campaign',
    html: '<p>Reference</p>',
    image: 'https://images.example/reference.jpg'
  },
  image: 'https://images.example/design.jpg',
  linkContexts: { 'https://brand.example/p': ['Shop essentials'] },
  phone: 'https://images.example/phone.jpg',
  audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }],
  ready: true,
  sendAt: null,
  schedulingEnabled: true,
  klaviyoUrl: null
}
let saved = base
beforeEach(() => {
  vi.clearAllMocks()
  sessionStorage.clear()
  saved = structuredClone(base)
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.setAttribute('open', '')
    }
  })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.removeAttribute('open')
    }
  })
  m.fetch.mockImplementation(async (_url: string, init: RequestInit) => {
    const { op, input } = JSON.parse(init.body as string)
    if (op === 'suggest-copy')
      return new Response(
        JSON.stringify({ suggestion: 'Feel at home in your routine' })
      )
    if (op === 'revise-draft')
      return new Response(
        JSON.stringify({
          draftRevision: {
            reply: 'The headline can be shorter.',
            changes: [
              { target: 'line', position: 0, text: 'Everyday essentials' }
            ],
            next: null
          }
        })
      )
    if (op === 'save') {
      saved = { ...saved, revision: saved.revision + 1, edits: input.edits }
    }
    if (op === 'schedule')
      saved = { ...saved, state: 'pushing', progress: 'Preparing the campaign' }
    return new Response(JSON.stringify({ campaign: saved }), { status: 200 })
  })
  vi.stubGlobal('fetch', m.fetch)
})
describe('embedded creation preview', () => {
  it('keeps the completed email and its audience, date, preview text and actions inside the parent workflow', async () => {
    saved = {
      ...base,
      journey: 'send',
      edits: { ...base.edits, date: '2027-01-12' }
    }
    const host = render(
      <section aria-label="Creation workflow">
        <ReferenceCampaignModal
          embedded
          campaignId={id}
          appearance="campaigns"
          onClose={vi.fn()}
        />
      </section>
    )
    expect(screen.queryByText('Choose an engaged audience')).toBeNull()
    expect(
      await screen.findByText('Preview text: Made for your next day')
    ).toBeVisible()
    const workflow = screen.getByRole('region', { name: 'Creation workflow' })
    expect(
      workflow.querySelector('.reference-campaign-embedded')
    ).not.toBeNull()
    expect(
      within(workflow).getByRole('button', { name: 'Save draft' })
    ).toBeVisible()
    expect(
      within(workflow).getByText('Edit', { selector: 'summary' })
    ).toBeVisible()
    expect(
      within(workflow).getByRole('button', { name: 'Approve and schedule' })
    ).toBeVisible()
    expect(within(workflow).getByLabelText('Audience')).toHaveValue('Engaged90')
    expect(
      within(workflow).getByRole('img', {
        name: 'Your rendered brand email design'
      })
    ).toBeVisible()
    expect(host.container.querySelector('dialog')).toBeNull()
    expect(document.querySelectorAll('dialog')).toHaveLength(0)
  })
  it.each([false, true])(
    'retries the same failed generation from the embedded preview, with saved draft: %s',
    async (held) => {
      saved = {
        ...base,
        state: 'failed',
        ready: held,
        canAcceptDraft: held,
        progress: 'Checking links failed',
        error: 'A product link could not be checked.',
        canRetryGeneration: true
      }
      render(
        <ReferenceCampaignModal
          embedded
          campaignId={id}
          appearance="campaigns"
          onClose={vi.fn()}
        />
      )
      fireEvent.click(
        await screen.findByRole('button', { name: 'Retry generation' })
      )
      await waitFor(() =>
        expect(m.fetch).toHaveBeenCalledWith(
          '/api/v1/reference-campaigns',
          expect.objectContaining({
            body: JSON.stringify({ op: 'retry', input: { id, revision: 1 } })
          })
        )
      )
      expect(document.querySelectorAll('dialog')).toHaveLength(0)
    }
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
function TestReferenceEditor() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open reference editor
      </button>
      {open ? (
        <ReferenceCampaignModal
          referenceId={id}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}

function open() {
  render(<TestReferenceEditor />)
  fireEvent.click(screen.getByRole('button', { name: 'Open reference editor' }))
}

it('links to Campaigns Check without starting a design from the gallery', () => {
  render(<UseReferenceDesign id={id} />)
  const link = screen.getByRole('link', { name: 'Use this design' })
  expect(link).toHaveAttribute('href', `/plan?mode=single&reference=${id}`)
  fireEvent.click(link, { ctrlKey: true })
  expect(m.fetch).not.toHaveBeenCalled()
})

it('keeps the reference, send settings and editable GROS conversation in the approval modal', async () => {
  saved = {
    ...saved,
    journey: 'send',
    title: 'Digital gift cards',
    edits: { ...saved.edits, date: '2027-01-20' }
  }
  render(
    <ReferenceCampaignModal
      campaignId={id}
      appearance="campaigns"
      onClose={() => {}}
    />
  )
  const modal = await screen.findByRole('dialog', {
    name: 'Digital gift cards'
  })
  expect(modal).toBeVisible()
  expect(
    screen.getByRole('list', { name: 'Send an email progress' })
  ).toHaveTextContent('Approve')
  expect(screen.getByRole('combobox', { name: 'Audience' })).toHaveValue(
    'Engaged90'
  )
  expect(screen.getByText(/Jan 20.*10:00/)).toBeVisible()
  expect(screen.getByAltText('Full selected reference design')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Shorter copy' }))
  expect(
    screen.getByRole('textbox', { name: 'Tell GROS what to change' })
  ).toHaveValue('Make the email copy shorter.')
  fireEvent.click(screen.getByRole('button', { name: 'Send to GROS' }))
  expect(await screen.findByText('The headline can be shorter.')).toBeVisible()
  expect(
    screen.queryByRole('button', { name: 'Shorter copy' })
  ).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Apply changes' }))
  expect(
    await screen.findByText('Your version has been updated.')
  ).toBeVisible()
  const requests = m.fetch.mock.calls.map(([, init]) => JSON.parse(init.body))
  expect(
    requests.find((entry) => entry.op === 'revise-draft').input
  ).toMatchObject({
    id,
    revision: 1,
    instruction: 'Make the email copy shorter.',
    history: []
  })
  expect(
    requests.find((entry) => entry.op === 'save').input.edits.copy
  ).toEqual([{ position: 0, text: 'Everyday essentials' }])
  expect(requests.some((entry) => entry.op === 'schedule')).toBe(false)
})
describe('dedicated reference campaign modal', () => {
  it('asks GROS for a copy revision and requires explicit acceptance before saving it', async () => {
    open()
    fireEvent.click(await screen.findByText('Talk to GROS'))
    fireEvent.change(screen.getByLabelText('What should GROS change?'), {
      target: { value: 'Make the headline warmer' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Suggest a rewrite' }))
    await waitFor(() =>
      expect(screen.getByLabelText('Email copy')).toHaveValue(
        'Feel at home in your routine'
      )
    )
    expect(saved.edits.copy).toBeUndefined()
    expect(JSON.parse(m.fetch.mock.calls.at(-1)![1].body)).toEqual({
      op: 'suggest-copy',
      input: {
        id,
        revision: 1,
        position: 0,
        instruction: 'Make the headline warmer'
      }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save copy' }))
    expect(await screen.findByText('Draft saved')).toBeVisible()
    expect(saved.edits.copy).toEqual([
      { position: 0, text: 'Feel at home in your routine' }
    ])
  })
  it('starts the exact selected design when opened explicitly', async () => {
    open()
    expect(
      await screen.findByRole('dialog', { name: 'Make this design yours' })
    ).toBeVisible()
    await screen.findByAltText('Your rendered brand email design')
    expect(JSON.parse(m.fetch.mock.calls[0]![1].body)).toEqual({
      op: 'start',
      input: { reference: id, request: expect.any(String) }
    })
    expect(screen.getByAltText('Full selected reference design')).toBeVisible()
  })
  it('shows real capture/render progress while keeping the selected email visible', async () => {
    saved = {
      ...saved,
      state: 'rendering',
      image: null,
      phone: null,
      progress: 'Rendering your desktop and phone previews'
    }
    open()
    expect(
      await screen.findByText('Rendering your desktop and phone previews')
    ).toBeVisible()
    expect(screen.getByRole('list', { name: 'Design progress' })).toBeVisible()
    expect(screen.getByAltText('Full selected reference design')).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Review schedule' })
    ).toBeDisabled()
  })
  it('saves editable subject, preview and links with the expected version', async () => {
    open()
    await screen.findByAltText('Your rendered brand email design')
    fireEvent.change(screen.getByLabelText('Subject line'), {
      target: { value: 'A new subject' }
    })
    fireEvent.change(screen.getByLabelText('Preview text'), {
      target: { value: 'A complementary preview' }
    })
    fireEvent.click(screen.getByText('Links attached'))
    fireEvent.change(
      screen.getByLabelText('Shop essentials', { exact: true }),
      {
        target: { value: 'https://brand.example/new' }
      }
    )
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    await screen.findByText('Draft saved')
    const writes = m.fetch.mock.calls
      .map((c) => JSON.parse(c[1].body))
      .filter((c) => c.op === 'save')
    expect(writes).toEqual([
      {
        op: 'save',
        input: {
          id,
          revision: 1,
          edits: expect.objectContaining({
            subject: 'A new subject',
            preview: 'A complementary preview',
            links: [
              {
                from: 'https://brand.example/p',
                to: 'https://brand.example/new'
              }
            ]
          })
        }
      }
    ])
  })
  it('reviews the saved date, store timezone and audience before explicit scheduling', async () => {
    open()
    await screen.findByAltText('Your rendered brand email design')
    fireEvent.change(screen.getByLabelText('Date'), {
      target: { value: '2027-04-01' }
    })
    fireEvent.change(screen.getByLabelText('Time'), {
      target: { value: '14:30' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Review schedule' }))
    await screen.findByText('Ready to schedule?')
    expect(
      screen.getByText('Thu, Apr 1 at 2:30 PM, New York time')
    ).toBeVisible()
    expect(screen.getByText('Engaged 90 days')).toBeVisible()
    expect(
      m.fetch.mock.calls
        .map((c) => JSON.parse(c[1].body))
        .filter((c) => c.op === 'schedule')
    ).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Schedule campaign' }))
    await waitFor(() =>
      expect(
        m.fetch.mock.calls.map((c) => JSON.parse(c[1].body))
      ).toContainEqual({
        op: 'schedule',
        input: { id, revision: 2, confirmed: true }
      })
    )
  })
  it('preserves unsaved edits and the same job request when the modal is closed and reopened', async () => {
    open()
    await screen.findByAltText('Your rendered brand email design')
    fireEvent.change(screen.getByLabelText('Subject line'), {
      target: { value: 'Keep this edit' }
    })
    fireEvent.click(
      screen.getByRole('button', { name: 'Close campaign designer' })
    )
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(
      screen.getByRole('button', { name: 'Open reference editor' })
    )
    await waitFor(() =>
      expect(screen.getByLabelText('Subject line')).toHaveValue(
        'Keep this edit'
      )
    )
    const starts = m.fetch.mock.calls
      .map((c) => JSON.parse(c[1].body))
      .filter((c) => c.op === 'start')
    expect(starts).toHaveLength(2)
    expect(starts[0].input.request).toBe(starts[1].input.request)
  })
  it('reviews real HTML at desktop and phone widths with labelled destinations outside the sandbox', async () => {
    saved = {
      ...saved,
      html: '<!doctype html><html><body><h1>Our essentials</h1><a>Shop essentials</a></body></html>'
    }
    open()
    const preview = await screen.findByTitle('Your email HTML')
    expect(preview).toHaveAttribute('sandbox', '')
    expect(preview).toHaveAttribute('referrerpolicy', 'no-referrer')
    expect(preview).toHaveAttribute('srcdoc', saved.html)
    expect(preview).toHaveStyle({ width: '600px' })
    expect(screen.queryByAltText('Your rendered brand email design')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Phone preview' }))
    expect(screen.getByTitle('Your phone email HTML')).toHaveStyle({
      width: '375px'
    })
    fireEvent.click(screen.getByText('Links attached'))
    const destination = screen.getByRole('link', {
      name: 'Open Shop essentials'
    })
    expect(destination).toHaveAttribute('href', 'https://brand.example/p')
    expect(destination).toHaveAttribute('rel', 'noopener noreferrer')
    fireEvent.change(
      screen.getByLabelText('Shop essentials', { exact: true }),
      {
        target: { value: 'https://www.brand.example/new' }
      }
    )
    expect(
      screen.getByRole('link', { name: 'Open Shop essentials' })
    ).toHaveAttribute('href', 'https://www.brand.example/new')
  })
  it.each([
    'https://foreign.example/product',
    'javascript:alert(1)',
    'https://name:pass@brand.example/p',
    'https://brand.example:444/p'
  ])(
    'does not expose typed unsafe or foreign destination %s as a review link',
    async (url) => {
      open()
      await screen.findByAltText('Your rendered brand email design')
      fireEvent.click(screen.getByText('Links attached'))
      fireEvent.change(
        screen.getByLabelText('Shop essentials', { exact: true }),
        {
          target: { value: url }
        }
      )
      expect(
        screen.queryByRole('link', { name: 'Open Shop essentials' })
      ).toBeNull()
    }
  )
  it('shows each real step while the email goes into Klaviyo, never as done early', async () => {
    saved = {
      ...saved,
      state: 'scheduling',
      progress: 'Waiting for Klaviyo to confirm the scheduled campaign',
      sendAt: '2027-04-01T18:30:00.000Z',
      delivery: { done: 3, waiting: false }
    }
    open()
    expect(
      await screen.findByRole('dialog', { name: 'Putting it in Klaviyo' })
    ).toBeVisible()
    expect(
      screen.getByText('Thu, Apr 1 at 2:30 PM, New York time')
    ).toBeVisible()
    const steps = within(
      screen.getByRole('list', { name: 'Progress in Klaviyo' })
    ).getAllByRole('listitem')
    expect(steps.map((step) => step.dataset.done)).toEqual([
      'true',
      'true',
      'true',
      'false'
    ])
    expect(steps[3]).toHaveAttribute('aria-current', 'step')
    expect(screen.queryByText('Scheduled in Klaviyo')).toBeNull()
    // Nothing can be edited on the way.
    expect(screen.queryByRole('textbox')).toBeNull()
  })
  it('says when the push continues later', async () => {
    saved = {
      ...saved,
      state: 'pushing',
      delivery: { done: 1, waiting: true }
    }
    open()
    expect(await screen.findByText(/needs a little longer/)).toBeVisible()
  })
  it('leaves the last look when the email was queued but the answer was lost', async () => {
    saved = {
      ...saved,
      edits: { ...saved.edits, date: '2027-04-01' },
      error: 'Klaviyo could not prepare this campaign.'
    }
    const answer = m.fetch.getMockImplementation()!
    m.fetch.mockImplementation(async (url: string, init: RequestInit) => {
      if (JSON.parse(init.body as string).op !== 'schedule')
        return answer(url, init)
      saved = {
        ...saved,
        state: 'pushing',
        error: null,
        delivery: { done: 0, waiting: false }
      }
      throw new TypeError('Failed to fetch')
    })
    open()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Review schedule' })
    )
    const go = await screen.findByRole('button', { name: 'Schedule campaign' })
    // The reason the last try stopped was already read on the step before.
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(go)
    expect(
      await screen.findByRole('dialog', { name: 'Putting it in Klaviyo' })
    ).toBeVisible()
    expect(
      screen.queryByRole('button', { name: 'Schedule campaign' })
    ).toBeNull()
  })
  it('shows a scheduled email once, with one link to Klaviyo and a way back to draft', async () => {
    saved = {
      ...saved,
      state: 'scheduled',
      sendAt: '2027-04-01T18:30:00.000Z',
      canPullBack: true,
      klaviyoUrl: 'https://www.klaviyo.com/campaign/C1/wizard',
      delivery: { done: 4, waiting: false }
    }
    open()
    expect(
      await screen.findByRole('dialog', { name: 'Scheduled in Klaviyo' })
    ).toBeVisible()
    expect(screen.getAllByText('Your everyday collection')).toHaveLength(1)
    expect(screen.getAllByRole('link')).toEqual([
      screen.getByRole('link', { name: 'Open in Klaviyo' })
    ])
    expect(screen.queryByText(/Opening reference/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Phone preview' })).toBeVisible()
    expect(screen.getByRole('button', { name: /^Download/ })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Pull back to draft' }))
    await waitFor(() =>
      expect(
        m.fetch.mock.calls.map((c) => JSON.parse(c[1].body))
      ).toContainEqual({
        op: 'pullback',
        input: { id, revision: 1, confirmed: true }
      })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('never calls an unconfirmed schedule done, and says what to do', async () => {
    saved = {
      ...saved,
      state: 'unknown',
      error: 'Klaviyo has not confirmed the selected send time.',
      klaviyoUrl: 'https://www.klaviyo.com/campaign/C1/wizard',
      delivery: { done: 3, waiting: false }
    }
    open()
    expect(
      await screen.findByRole('dialog', { name: 'Check this in Klaviyo' })
    ).toBeVisible()
    expect(screen.getByRole('alert')).toHaveTextContent('has not confirmed')
    expect(screen.getByRole('link', { name: 'Open in Klaviyo' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull()
  })
})
