import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  edit: vi.fn(),
  save: vi.fn(),
  push: vi.fn(),
  duplicate: vi.fn()
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push })
}))
vi.mock('./edit-action', () => ({ editPopup: mocks.edit }))
vi.mock('./actions', () => ({
  brandStyleReset: vi.fn(),
  duplicateBrandPopup: mocks.duplicate,
  publishBrandPopup: vi.fn(),
  saveBrandPopup: mocks.save,
  setBrandPopupStatus: vi.fn()
}))
import { PopupEditor, playMs } from './editor'
import { keepFirstRequest, takeFirstRequest } from './first-request'
import { popupCodeChoice, popupTeaserChoice } from './editor-chat'
import { compileTemplate } from './compile'
import { parseContent } from './content'
import type { PopupEditorView } from './page-model'
import { splitStyles } from './samples/split'
import { parseSchema } from './compile'
import {
  keepPopupDraft,
  popupDraftKey,
  restorePopupDraft
} from './draft-recovery'

const view = () =>
  ({
    popup: {
      id: '00000000-0000-4000-8000-000000000010',
      name: 'Welcome popup',
      revision: 1,
      status: 'draft',
      content: parseContent({
        questions: [{ text: 'Who is it for?', options: ['Me', 'A gift'] }]
      }).content
    },
    template: {
      title: 'Ask first',
      compiled: compileTemplate({ html: '<h2>Welcome</h2>', css: '' }).compiled,
      version: 1,
      newer: null
    },
    brandName: 'Meadow',
    codes: [],
    maxDiscountPercent: 20,
    lists: [],
    listsAreSample: true,
    listsError: null,
    fonts: [],
    photos: [
      { url: 'https://meadow.example/a.jpg', alt: 'Product A' },
      { url: 'https://meadow.example/b.jpg', alt: 'Product B' }
    ],
    stateWords: 'Draft',
    counts: 'No visits recorded yet',
    stats: null,
    answers: [],
    alerts: [],
    testing: null,
    lift: null,
    tested: 0,
    canEdit: true
  }) as unknown as PopupEditorView
/** Display opens from Details, another version from the … menu (POP-UX-201). */
function openAdvanced(part: 'Display' | 'Optimize') {
  if (part === 'Display') {
    const details = screen.getByRole('button', { name: /^Details/ })
    if (details.getAttribute('aria-expanded') !== 'true')
      fireEvent.click(details)
    fireEvent.click(screen.getByRole('button', { name: /^When: / }))
    return
  }
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  fireEvent.click(screen.getByRole('button', { name: 'Try another version' }))
}
const backToChat = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Back to chat' }))
const teaserSwitch = () =>
  screen.getByRole('switch', { name: 'Show teaser button' })
/** The title says so while something is not saved. */
const expectSaved = () =>
  expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument()
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
beforeEach(() => {
  vi.clearAllMocks()
  sessionStorage.clear()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  )
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
})
describe('direct teaser requests', () => {
  it.each([
    'No teaser',
    'Remove the teaser',
    'Please turn off my teaser',
    "I don't want a teaser",
    "I don't wanna keep a teaser"
  ])('turns off for %s', (request) =>
    expect(popupTeaserChoice(request)).toBe(false)
  )
  it.each(['Add a teaser', 'Enable the teaser', 'Please turn on my teaser'])(
    'turns on for %s',
    (request) => expect(popupTeaserChoice(request)).toBe(true)
  )
  it.each([
    "Don't remove the teaser",
    'Remove the teaser text',
    'Hide the teaser on mobile',
    'Show the teaser after closing',
    'Should I remove the teaser?'
  ])('leaves nuanced requests to the editor: %s', (request) =>
    expect(popupTeaserChoice(request)).toBeNull()
  )
})
describe('popup studio', () => {
  it('offers no teaser in automatic and manual modes, hides its settings and saves the choice', async () => {
    mocks.save.mockResolvedValue({ revision: 2, message: 'Saved' })
    render(<PopupEditor view={view()} />)
    openAdvanced('Display')
    const teaser = screen.getByRole('combobox', { name: 'Teaser' })
    fireEvent.change(teaser, { target: { value: 'none' } })
    expect(
      screen.queryByRole('tab', { name: 'Button' })
    ).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Teaser text')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Teaser position')).not.toBeInTheDocument()
    expect(screen.getByText(/Closing it leaves no floating tab/)).toBeVisible()
    fireEvent.click(screen.getByRole('radio', { name: 'Manual' }))
    expect(teaser).toHaveValue('none')
    fireEvent.click(screen.getByRole('button', { name: 'Save for later' }))
    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith(
        expect.objectContaining({
          content: expect.objectContaining({
            display: expect.objectContaining({
              teaser: false,
              mode: 'manual',
              dismissDays: 7
            })
          })
        })
      )
    )
    expect(mocks.edit).not.toHaveBeenCalled()
  })
  it('restores teaser text and appearance when a teaser is added again', () => {
    const data = view()
    data.popup.content.values.teaserLabel = 'Open my reward'
    data.popup.content.display = {
      ...data.popup.content.display,
      teaserPosition: 'bottom_right',
      teaserShape: 'rectangle',
      teaserClose: true
    }
    render(<PopupEditor view={data} />)
    openAdvanced('Display')
    const teaser = screen.getByRole('combobox', { name: 'Teaser' })
    fireEvent.change(teaser, { target: { value: 'none' } })
    fireEvent.change(teaser, { target: { value: 'before_and_after' } })
    expect(screen.getByLabelText('Teaser text')).toHaveValue('Open my reward')
    expect(screen.getByLabelText('Teaser position')).toHaveValue('bottom_right')
    expect(screen.getByLabelText('Teaser shape')).toHaveValue('rectangle')
    expect(
      screen.getByLabelText('Allow visitors to dismiss the teaser')
    ).toBeChecked()
    expect(screen.getByRole('tab', { name: 'Button' })).toBeVisible()
  })
  it('removes a selected teaser through chat without AI and supports undo', () => {
    render(<PopupEditor view={view()} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Button' }))
    fireEvent.change(screen.getByLabelText('Describe a popup change'), {
      target: { value: 'Remove the teaser' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send popup change' }))
    expect(mocks.edit).not.toHaveBeenCalled()
    expect(
      screen.queryByRole('tab', { name: 'Button' })
    ).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Questions' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    expect(screen.getByTitle('Welcome popup preview')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Undo last change' }))
    expect(screen.getByRole('tab', { name: 'Button' })).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Reveal your reward' })
    ).toBeVisible()
  })
  it('opens teaser controls from chat independently of the selected visitor step', () => {
    const data = view()
    data.popup.content.display.teaser = false
    render(<PopupEditor view={data} />)
    fireEvent.change(screen.getByLabelText('Describe a popup change'), {
      target: { value: 'Teaser settings' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send popup change' }))
    const teaser = screen.getByRole('combobox', { name: 'Teaser' })
    expect(teaser).toHaveValue('none')
    fireEvent.change(teaser, { target: { value: 'after' } })
    expect(screen.getByRole('tab', { name: 'Button' })).toBeVisible()
    expect(mocks.edit).not.toHaveBeenCalled()
  })
  it('starts with chat and keeps teaser settings and every visitor step reachable', () => {
    render(<PopupEditor view={view()} />)
    expect(screen.getByText('Want to change anything?')).toBeVisible()
    expect(
      screen.queryByLabelText('Headline', { exact: true })
    ).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Button' }))
    expect(
      screen.getByRole('button', { name: 'Reveal your reward' })
    ).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }))
    expect(screen.getByLabelText('Teaser text')).toBeVisible()
    fireEvent.change(screen.getByLabelText('Teaser text'), {
      target: { value: 'Open my offer' }
    })
    expect(screen.getByRole('button', { name: 'Open my offer' })).toBeVisible()
    expect(screen.getByText('Unsaved changes')).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: /^(Your code|Thanks)$/ }))
    expect(screen.getByLabelText('Success headline')).toBeVisible()
  })
  it('applies an AI edit as an undoable draft and shows failures without claiming success', async () => {
    const data = view()
    const edited = {
      ...data.popup.content,
      values: { ...data.popup.content.values, heading: 'Your next favourite' }
    }
    mocks.edit
      .mockResolvedValueOnce({
        content: edited,
        message: 'Updated your headline.'
      })
      .mockRejectedValueOnce(new Error('network'))
    render(<PopupEditor view={data} />)
    fireEvent.change(screen.getByLabelText('Describe a popup change'), {
      target: { value: 'Improve the headline' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send popup change' }))
    expect(await screen.findByText('Updated your headline.')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Undo last change' }))
    expect(
      screen.queryByRole('button', { name: 'Undo last change' })
    ).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Describe a popup change'), {
      target: { value: 'Try again' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send popup change' }))
    await waitFor(() =>
      expect(screen.getByText(/The edit could not finish/)).toBeVisible()
    )
  })
  it('saves and goes to the Ready to go live screen instead of publishing here', async () => {
    mocks.save.mockResolvedValue({ revision: 2, message: 'Saved' })
    render(<PopupEditor view={view()} />)
    expect(
      screen.queryByRole('button', { name: 'Review & publish' })
    ).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Popup name'), {
      target: { value: 'Renamed popup' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Go live' }))
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith(
        '/popups/00000000-0000-4000-8000-000000000010/ready',
        { scroll: false }
      )
    )
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Renamed popup', expected: 1 })
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
  it('keeps the details folded until asked, and folds them when the owner chats (POP-UX-201)', () => {
    render(<PopupEditor view={view()} />)
    const details = screen.getByRole('button', { name: /^Details/ })
    expect(details).toHaveAttribute('aria-expanded', 'false')
    expect(details).toHaveTextContent('Every page but checkout')
    fireEvent.click(details)
    expect(details).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: /^Shows on: / })).toBeVisible()
    fireEvent.focus(screen.getByLabelText('Describe a popup change'))
    expect(details).toHaveAttribute('aria-expanded', 'false')
  })
  it('plays the steps by itself, once', () => {
    vi.useFakeTimers()
    render(<PopupEditor view={view()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Play it' }))
    const now = () =>
      screen
        .getAllByRole('tab')
        .find(
          (t) =>
            t.ariaSelected === 'true' ||
            t.getAttribute('aria-selected') === 'true'
        )!.textContent
    expect(now()).toBe('Button')
    for (const step of ['Questions', 'Email', 'Thanks']) {
      act(() => void vi.advanceTimersByTime(playMs))
      expect(now()).toBe(step)
    }
    act(() => void vi.advanceTimersByTime(playMs))
    expect(screen.getByRole('button', { name: 'Play it' })).toBeVisible()
    vi.useRealTimers()
  })
  it('sends the words from "What popup are we building today?" to the chat once', async () => {
    keepFirstRequest('Make it feel like a holiday gift')
    mocks.edit.mockResolvedValue({ message: 'Done.' })
    render(<PopupEditor view={view()} />)
    expect(
      await screen.findByText('Make it feel like a holiday gift')
    ).toBeVisible()
    await screen.findByText('Done.')
    expect(mocks.edit).toHaveBeenCalledTimes(1)
    expect(takeFirstRequest()).toBe('')
  })
  it('waits for what only the owner can fix before Go live', () => {
    const data = view()
    data.popup.content.values.consentText = ''
    render(<PopupEditor view={data} />)
    expect(screen.getByText('Add the consent wording')).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Fix 1 to go live' })
    ).toBeDisabled()
  })
  it('shows a live popup’s results and folds them to chat', () => {
    const data = view()
    data.popup.status = 'published'
    data.popup.publishedRevision = 1
    data.stateWords = 'Live: your store shows it'
    data.stats = {
      views: 8078,
      submissions: 412,
      held: 0,
      requested: 412,
      failed: 0
    }
    data.answers = [
      {
        question: 'Skin type?',
        answers: [
          { answer: 'Dry', count: 3 },
          { answer: 'Oily', count: 1 }
        ]
      }
    ]
    data.alerts = [{ kind: 'signups_waiting', message: '2 emails wait.' }]
    render(<PopupEditor view={data} />)
    expect(screen.getByText('8,078')).toBeVisible()
    expect(screen.getByText('5.1%')).toBeVisible()
    expect(screen.getByText('75%')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Connect Klaviyo' })).toBeVisible()
    fireEvent.focus(screen.getByLabelText('Describe a popup change'))
    const results = screen.getByRole('button', { name: /^Results/ })
    expect(results).toHaveAttribute('aria-expanded', 'false')
    expect(results).toHaveTextContent('412 new emails')
    expect(screen.getByRole('button', { name: 'Turn off' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  })
  it('allows staff to preview but disables AI and direct edits', () => {
    render(<PopupEditor view={{ ...view(), canEdit: false }} />)
    expect(screen.getByLabelText('Describe a popup change')).toBeDisabled()
    expect(
      screen.queryByRole('button', { name: 'Go live' })
    ).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }))
    expect(screen.getByLabelText('Question 1')).toBeDisabled()
    openAdvanced('Display')
    expect(screen.getByRole('combobox', { name: 'Teaser' })).toBeDisabled()
  })
})

describe('popup chat tools and optimization', () => {
  it('shows the four quick buttons only until the conversation starts', () => {
    render(<PopupEditor view={view()} />)
    const quick = () =>
      screen.queryByRole('group', { name: 'Popup chat tools' })
    fireEvent.click(screen.getByRole('button', { name: 'Change the offer' }))
    expect(quick()).not.toBeInTheDocument()
    // Closing a tool that was only looked at goes back to the start.
    fireEvent.click(
      screen.getByRole('button', { name: 'Close change the offer' })
    )
    expect(quick()).toBeVisible()
    fireEvent.change(screen.getByLabelText('Describe a popup change'), {
      target: { value: 'Change the offer' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send popup change' }))
    fireEvent.click(
      screen.getByRole('button', { name: 'Close change the offer' })
    )
    expect(quick()).not.toBeInTheDocument()
  })
  it('opens an image picker from chat, changes the actual preview, and keeps chat when switching tabs', () => {
    render(<PopupEditor view={view()} />)
    fireEvent.change(screen.getByLabelText('Describe a popup change'), {
      target: { value: 'Change the photo' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send popup change' }))
    expect(mocks.edit).not.toHaveBeenCalled()
    expect(
      screen.getByRole('dialog', { name: 'Choose an image' })
    ).toBeVisible()
    fireEvent.click(
      screen.getByRole('button', { name: 'Use image 2: Product B' })
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(
      screen.getByTitle('Welcome popup preview').getAttribute('srcdoc')
    ).toContain('https://meadow.example/b.jpg')
    openAdvanced('Display')
    expect(screen.getByRole('radio', { name: 'Automatic' })).toBeChecked()
    expect(
      screen.queryByRole('spinbutton', { name: 'Shows after (seconds)' })
    ).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'Manual' }))
    expect(
      screen.getByRole('spinbutton', { name: 'Shows after (seconds)' })
    ).toBeVisible()
    fireEvent.change(
      screen.getByRole('spinbutton', { name: 'Shows after (seconds)' }),
      { target: { value: '15' } }
    )
    fireEvent.click(screen.getByRole('radio', { name: 'Automatic' }))
    expect(screen.getByText('15 seconds')).toBeVisible()
    backToChat()
    expect(screen.getByText('Change the photo')).toBeVisible()
    expect(screen.getByAltText('Current popup picture')).toHaveAttribute(
      'src',
      'https://meadow.example/b.jpg'
    )
  })
  it('compares an AI alternative without changing the draft until explicitly applied', async () => {
    const data = view()
    mocks.edit.mockResolvedValue({
      content: {
        ...data.popup.content,
        values: { ...data.popup.content.values, heading: 'A better headline' }
      },
      message: 'Try this shorter headline.'
    })
    render(<PopupEditor view={data} />)
    openAdvanced('Optimize')
    expect(screen.getByRole('checkbox', { name: 'Buttons' })).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Create alternative' }))
    expect(
      await screen.findByRole('button', { name: 'Use this version' })
    ).toBeVisible()
    expect(mocks.edit).toHaveBeenCalledWith(
      expect.objectContaining({
        intent: 'optimize',
        areas: ['image', 'headline', 'cta', 'timing']
      })
    )
    expectSaved()
    fireEvent.click(screen.getByRole('button', { name: 'Current' }))
    fireEvent.click(screen.getByRole('button', { name: 'Alternative' }))
    fireEvent.click(screen.getByRole('button', { name: 'Use this version' }))
    expect(screen.getByText('Unsaved changes')).toBeVisible()
  })
  it('rejects stale alternatives after another edit', async () => {
    const data = view()
    mocks.edit.mockResolvedValue({
      content: {
        ...data.popup.content,
        values: { ...data.popup.content.values, heading: 'Alternative' }
      }
    })
    render(<PopupEditor view={data} />)
    openAdvanced('Optimize')
    fireEvent.click(screen.getByRole('button', { name: 'Create alternative' }))
    await screen.findByRole('button', { name: 'Use this version' })
    backToChat()
    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }))
    fireEvent.change(screen.getByLabelText('Headline', { exact: true }), {
      target: { value: 'My own headline' }
    })
    openAdvanced('Optimize')
    expect(
      screen.queryByRole('button', { name: 'Use this version' })
    ).not.toBeInTheDocument()
    expect(screen.getByText(/Create a fresh alternative/)).toBeVisible()
  })
})

describe('popup visibility and draft status', () => {
  it.each([
    "Don't show code at the end",
    'Hide the discount code',
    "I don't wanna show the code",
    'No code at the end'
  ])('hides a code directly for %s', (request) =>
    expect(popupCodeChoice(request)).toBe(false)
  )
  it.each([
    'Hide the code on mobile',
    "Don't remove the code",
    'Change the discount code',
    'Should I hide the code?'
  ])('keeps an ambiguous request in the editor for %s', (request) =>
    expect(popupCodeChoice(request)).toBeNull()
  )
  it('lets a disabled teaser be enabled directly without leaving Display', () => {
    const data = view()
    data.popup.content.display.teaser = false
    render(<PopupEditor view={data} />)
    openAdvanced('Display')
    fireEvent.click(teaserSwitch())
    expect(screen.getByRole('combobox', { name: 'Teaser' })).toBeVisible()
    expect(screen.getByRole('tab', { name: 'Button' })).toBeInTheDocument()
    expect(screen.queryByText('Automatic display')).not.toBeInTheDocument()
    expect(screen.queryByText(/0 views/)).not.toBeInTheDocument()
  })

  it('hides code through chat without AI and supports undo', async () => {
    const data = view()
    data.popup.content.offer = {
      mode: 'code',
      codeId: '00000000-0000-4000-8000-000000000015',
      code: 'WELCOME15',
      percent: 15
    }
    data.popup.content.success = { showCode: true }
    render(<PopupEditor view={data} />)
    fireEvent.click(screen.getByRole('tab', { name: /^(Your code|Thanks)$/ }))
    fireEvent.change(screen.getByLabelText('Describe a popup change'), {
      target: { value: "Don't show code at the end" }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send popup change' }))
    expect(mocks.edit).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Undo last change' }))
    fireEvent.change(screen.getByLabelText('Describe a popup change'), {
      target: { value: "Don't show code at the end" }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send popup change' }))
    mocks.save.mockResolvedValueOnce({ revision: 2 })
    fireEvent.click(screen.getByRole('button', { name: 'Save for later' }))
    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith(
        expect.objectContaining({
          content: expect.objectContaining({ success: { showCode: false } })
        })
      )
    )
  })

  it('keeps unpublished revisions visible after saving a live popup', async () => {
    const data = view()
    data.popup.status = 'published'
    data.popup.publishedRevision = 1
    data.stateWords = 'Live: Klaviyo shows it on your website'
    render(<PopupEditor view={data} />)
    fireEvent.change(screen.getByLabelText('Popup name'), {
      target: { value: 'New name' }
    })
    expect(screen.getByText('Live')).toBeInTheDocument()
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    mocks.save.mockResolvedValueOnce({ revision: 2 })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(
        screen.getByText('Saved, not on your store yet')
      ).toBeInTheDocument()
    )
    // The live popup changes only after the check.
    expect(mocks.push).toHaveBeenCalledWith(
      '/popups/00000000-0000-4000-8000-000000000010/ready',
      { scroll: false }
    )
  })

  it('opens a discovered privacy link as Saved and keeps it with the next save', async () => {
    const data = view()
    data.prefilledPrivacy = true
    data.popup.content.values.privacyUrl = 'https://store.example/privacy'
    data.popup.content.sources.privacyUrl = 'site_privacy'
    render(<PopupEditor view={data} />)
    expectSaved()
    expect(screen.getByText('Saved', { exact: true })).toBeInTheDocument()
    mocks.save.mockResolvedValueOnce({ revision: 2 })
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }))
    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith(
        expect.objectContaining({
          content: expect.objectContaining({
            values: expect.objectContaining({
              privacyUrl: 'https://store.example/privacy'
            })
          })
        })
      )
    )
  })
})

describe('popup draft survival across deployments', () => {
  const scopeFor = (data: PopupEditorView) => ({
    popupId: data.popup.id,
    revision: data.popup.revision,
    templateVersion: data.template.version
  })
  const backupFor = (data: PopupEditorView) => ({
    name: 'Unsaved local name',
    content: data.popup.content,
    origins: data.popup.content.origins.join('\n'),
    include: data.popup.content.display.include.join('\n'),
    exclude: data.popup.content.display.exclude.join('\n')
  })

  it('catches a stale Server Action, retains the editor and offers a backed-up reload', async () => {
    const data = view()
    mocks.save.mockRejectedValueOnce(
      Object.assign(new Error('Server Action "old-build" was not found'), {
        name: 'UnrecognizedActionError'
      })
    )
    render(<PopupEditor view={data} />)
    fireEvent.change(screen.getByLabelText('Popup name'), {
      target: { value: 'Keep my work' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save for later' }))
    expect(
      await screen.findByText(
        /The editor was updated. Your unsaved changes are backed up/
      )
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Reload editor' })).toBeVisible()
    expect(screen.getByLabelText('Popup name')).toHaveValue('Keep my work')
    await waitFor(() =>
      expect(screen.getByText('Unsaved changes')).toBeVisible()
    )
    expect(restorePopupDraft(scopeFor(data))?.name).toBe('Keep my work')
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({ expected: 1 })
    )
    const leaving = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(leaving)
    expect(leaving.defaultPrevented).toBe(true)
  })

  it('restores unsaved name, content and exact multiline buffers after reloading the same revision', async () => {
    const data = view()
    const first = render(<PopupEditor view={data} />)
    fireEvent.change(screen.getByLabelText('Popup name'), {
      target: { value: 'My recovered popup' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }))
    fireEvent.change(screen.getByLabelText('Headline', { exact: true }), {
      target: { value: 'A recovered headline' }
    })
    openAdvanced('Display')
    fireEvent.click(screen.getByRole('radio', { name: 'Manual' }))
    fireEvent.change(screen.getByLabelText('Show on these pages'), {
      target: { value: '/new*\n/summer*\n\n' }
    })
    fireEvent.change(screen.getByLabelText('Hide on these pages'), {
      target: { value: '/cart*\n/checkout*\n' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Publishing setup' }))
    fireEvent.change(
      screen.getByLabelText('Websites allowed to show it (one per line)'),
      {
        target: { value: 'https://store.example\nhttps://www.store.example\n' }
      }
    )
    await waitFor(() =>
      expect(restorePopupDraft(scopeFor(data))?.name).toBe('My recovered popup')
    )
    first.unmount()
    render(<PopupEditor view={data} />)
    expect(
      await screen.findByText(/Restored your unsaved changes from this tab/)
    ).toBeVisible()
    expect(screen.getByLabelText('Popup name')).toHaveValue(
      'My recovered popup'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }))
    expect(screen.getByLabelText('Headline', { exact: true })).toHaveValue(
      'A recovered headline'
    )
    openAdvanced('Display')
    expect(screen.getByLabelText('Show on these pages')).toHaveValue(
      '/new*\n/summer*\n\n'
    )
    expect(screen.getByLabelText('Hide on these pages')).toHaveValue(
      '/cart*\n/checkout*\n'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Publishing setup' }))
    expect(
      screen.getByLabelText('Websites allowed to show it (one per line)')
    ).toHaveValue('https://store.example\nhttps://www.store.example\n')
    expect(screen.getByText('Unsaved changes')).toBeVisible()
  })

  it('never restores old local work over a newer server revision or a read-only popup', async () => {
    const data = view()
    keepPopupDraft(scopeFor(data), backupFor(data))
    const current = view()
    current.popup.revision = 2
    current.popup.name = 'Newer saved name'
    const rendered = render(<PopupEditor view={current} />)
    await waitFor(() => expectSaved())
    expect(screen.getByLabelText('Popup name')).toHaveValue('Newer saved name')
    expect(
      screen.queryByText(/Restored your unsaved changes/)
    ).not.toBeInTheDocument()
    rendered.unmount()
    render(<PopupEditor view={{ ...data, canEdit: false }} />)
    await waitFor(() =>
      expect(screen.getByLabelText('Popup name')).toBeDisabled()
    )
    expect(screen.getByLabelText('Popup name')).toHaveValue('Welcome popup')
  })

  it('keeps local edits visible and withholds reload if storage cannot preserve them', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Quota exceeded')
    })
    mocks.save.mockRejectedValueOnce(
      new Error('Failed to find Server Action "old-build"')
    )
    render(<PopupEditor view={view()} />)
    fireEvent.change(screen.getByLabelText('Popup name'), {
      target: { value: 'Still here' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save for later' }))
    expect(
      await screen.findByText(/this browser could not back up your edits/)
    ).toBeVisible()
    expect(screen.getByLabelText('Popup name')).toHaveValue('Still here')
    expect(
      screen.queryByRole('button', { name: 'Reload editor' })
    ).not.toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByText('Unsaved changes')).toBeVisible()
    )
  })

  it('retains edits on ordinary save failures without claiming a deployment issue', async () => {
    mocks.save.mockRejectedValueOnce(new Error('network unavailable'))
    render(<PopupEditor view={view()} />)
    fireEvent.change(screen.getByLabelText('Popup name'), {
      target: { value: 'Retry this name' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save for later' }))
    expect(
      await screen.findByText(
        /Your changes could not be saved. Your edits are still here/
      )
    ).toBeVisible()
    expect(screen.getByLabelText('Popup name')).toHaveValue('Retry this name')
    expect(
      screen.queryByRole('button', { name: 'Reload editor' })
    ).not.toBeInTheDocument()
  })

  it('clears the recovery copy and restored notice only after a confirmed save', async () => {
    const data = view()
    keepPopupDraft(scopeFor(data), backupFor(data))
    mocks.save.mockResolvedValueOnce({ revision: 2, message: 'Saved' })
    render(<PopupEditor view={data} />)
    await screen.findByText(/Restored your unsaved changes/)
    fireEvent.click(screen.getByRole('button', { name: 'Save for later' }))
    await waitFor(() => expectSaved())
    expect(sessionStorage.getItem(popupDraftKey(scopeFor(data)))).toBeNull()
    expect(
      screen.queryByText(/Restored your unsaved changes/)
    ).not.toBeInTheDocument()
    const leaving = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(leaving)
    expect(leaving.defaultPrevented).toBe(false)
  })

  it('preserves an owner-cleared privacy link while restoring other changes', async () => {
    const data = view()
    const local = backupFor(data)
    local.content = {
      ...local.content,
      sources: { ...local.content.sources, privacyUrl: 'owner' },
      values: { ...local.content.values, privacyUrl: '' }
    }
    keepPopupDraft(scopeFor(data), local)
    data.popup.content.values.privacyUrl = 'https://store.example/privacy'
    data.prefilledPrivacy = true
    render(<PopupEditor view={data} />)
    await screen.findByText(/Restored your unsaved changes/)
    expect(restorePopupDraft(scopeFor(data))?.content.values.privacyUrl).toBe(
      ''
    )
    expect(restorePopupDraft(scopeFor(data))?.content.sources.privacyUrl).toBe(
      'owner'
    )
  })

  it('preserves chat, visitor step, panel and preview input through Save revalidation and advances the next CAS', async () => {
    const data = view()
    mocks.save
      .mockResolvedValueOnce({ revision: 2 })
      .mockResolvedValueOnce({ revision: 3 })
    const rendered = render(<PopupEditor view={data} />)
    fireEvent.change(screen.getByLabelText('Describe a popup change'), {
      target: { value: 'No teaser' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send popup change' }))
    fireEvent.click(screen.getByRole('tab', { name: /^(Your code|Thanks)$/ }))
    openAdvanced('Display')
    const frame = screen.getByTitle(
      'Welcome popup preview'
    ) as HTMLIFrameElement
    const previewInput = frame.contentDocument!.createElement('input')
    previewInput.value = 'visitor@example.com'
    frame.contentDocument!.body.appendChild(previewInput)
    fireEvent.click(screen.getByRole('button', { name: 'Save for later' }))
    await waitFor(() => expectSaved())
    const saved = mocks.save.mock.calls[0]![0]
    rendered.rerender(
      <PopupEditor
        view={{
          ...data,
          popup: { ...data.popup, revision: 2, content: saved.content }
        }}
      />
    )
    expect(screen.getByRole('combobox', { name: 'Teaser' })).toBeVisible()
    expect(
      screen.getByRole('tab', { name: /^(Your code|Thanks)$/ })
    ).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTitle('Welcome popup preview')).toBe(frame)
    expect(frame.contentDocument!.body.contains(previewInput)).toBe(true)
    expect(previewInput.value).toBe('visitor@example.com')
    backToChat()
    expect(screen.getByText('No teaser', { exact: true })).toBeVisible()
    fireEvent.change(screen.getByLabelText('Popup name'), {
      target: { value: 'Second edit' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save for later' }))
    await waitFor(() =>
      expect(mocks.save).toHaveBeenLastCalledWith(
        expect.objectContaining({ expected: 2, name: 'Second edit' })
      )
    )
  })

  it('retains dirty local edits and their CAS revision when a newer server version arrives', async () => {
    const data = view()
    const rendered = render(<PopupEditor view={data} />)
    fireEvent.change(screen.getByLabelText('Popup name'), {
      target: { value: 'My unsaved name' }
    })
    await waitFor(() =>
      expect(restorePopupDraft(scopeFor(data))?.name).toBe('My unsaved name')
    )
    const newer = view()
    newer.popup.revision = 2
    newer.popup.name = 'Saved elsewhere'
    keepPopupDraft(scopeFor(newer), {
      ...backupFor(newer),
      name: 'Other revision recovery'
    })
    rendered.rerender(<PopupEditor view={newer} />)
    expect(
      await screen.findByText(/This popup has a newer saved version/)
    ).toBeVisible()
    expect(screen.getByLabelText('Popup name')).toHaveValue('My unsaved name')
    mocks.save.mockResolvedValueOnce({ error: 'This popup changed elsewhere.' })
    fireEvent.click(screen.getByRole('button', { name: 'Save for later' }))
    await screen.findByText('This popup changed elsewhere.')
    expect(mocks.save).toHaveBeenLastCalledWith(
      expect.objectContaining({ expected: 1, name: 'My unsaved name' })
    )
    expect(restorePopupDraft(scopeFor(data))?.name).toBe('My unsaved name')
    expect(restorePopupDraft(scopeFor(newer))?.name).toBe(
      'Other revision recovery'
    )
  })

  it('keeps just-typed edits and owner-cleared privacy when a same-revision RSC update discovers a link', async () => {
    const data = view()
    data.popup.content.sources.privacyUrl = 'owner'
    const rendered = render(<PopupEditor view={data} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }))
    fireEvent.change(screen.getByLabelText('Headline', { exact: true }), {
      target: { value: 'Words I just typed' }
    })
    await waitFor(() =>
      expect(restorePopupDraft(scopeFor(data))?.content.values.heading).toBe(
        'Words I just typed'
      )
    )
    const updated = {
      ...data,
      prefilledPrivacy: true,
      popup: {
        ...data.popup,
        content: {
          ...data.popup.content,
          values: {
            ...data.popup.content.values,
            privacyUrl: 'https://store.example/privacy'
          },
          sources: {
            ...data.popup.content.sources,
            privacyUrl: 'site_privacy' as const
          }
        }
      }
    }
    rendered.rerender(<PopupEditor view={updated} />)
    expect(screen.getByLabelText('Headline', { exact: true })).toHaveValue(
      'Words I just typed'
    )
    expect(restorePopupDraft(scopeFor(data))?.content.values.privacyUrl).toBe(
      ''
    )
    expect(restorePopupDraft(scopeFor(data))?.content.sources.privacyUrl).toBe(
      'owner'
    )
  })

  it('withholds safe reload and retains a valid prior backup when current content has validation problems', async () => {
    const data = view()
    render(<PopupEditor view={data} />)
    fireEvent.change(screen.getByLabelText('Popup name'), {
      target: { value: 'Valid local edit' }
    })
    await waitFor(() =>
      expect(restorePopupDraft(scopeFor(data))?.name).toBe('Valid local edit')
    )
    openAdvanced('Display')
    fireEvent.click(screen.getByRole('button', { name: 'Publishing setup' }))
    fireEvent.change(screen.getByLabelText('Privacy policy link'), {
      target: { value: 'javascript:alert(1)' }
    })
    mocks.save.mockRejectedValueOnce(
      new Error('Failed to find Server Action "old-build"')
    )
    fireEvent.click(screen.getByRole('button', { name: 'Save for later' }))
    await screen.findByText(/this browser could not back up your edits/)
    expect(
      screen.queryByRole('button', { name: 'Reload editor' })
    ).not.toBeInTheDocument()
    expect(screen.getByLabelText('Privacy policy link')).toHaveValue(
      'javascript:alert(1)'
    )
    expect(restorePopupDraft(scopeFor(data))?.name).toBe('Valid local edit')
    expect(restorePopupDraft(scopeFor(data))?.content.values.privacyUrl).toBe(
      ''
    )
  })
})

describe('preview switches and leaving the editor', () => {
  const codeOffer = {
    mode: 'code' as const,
    codeId: '00000000-0000-4000-8000-000000000015',
    code: 'WELCOME15',
    percent: 15
  }
  const other = () => {
    const data = view()
    data.popup.id = '00000000-0000-4000-8000-000000000020'
    data.popup.name = 'Second popup'
    data.popup.content.display.teaser = false
    data.popup.content.offer = codeOffer
    return data
  }

  it('turns the teaser off for real with its switch, as an unsaved change', () => {
    render(<PopupEditor view={view()} />)
    expect(teaserSwitch()).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(teaserSwitch())
    expect(
      screen.queryByRole('tab', { name: 'Button' })
    ).not.toBeInTheDocument()
    expect(screen.getByText('Unsaved changes')).toBeVisible()
    openAdvanced('Display')
    expect(screen.getByRole('combobox', { name: 'Teaser' })).toHaveValue('none')
  })

  it('opens popup B as saved with its own settings after changing popup A', () => {
    const rendered = render(<PopupEditor view={view()} />)
    fireEvent.click(teaserSwitch())
    rendered.rerender(<PopupEditor view={other()} />)
    expect(screen.getByLabelText('Popup name')).toHaveValue('Second popup')
    expect(teaserSwitch()).toHaveAttribute('aria-checked', 'false')
    expectSaved()
  })

  it('leaves straight away from the back arrow when nothing changed', () => {
    render(<PopupEditor view={view()} />)
    const back = screen.getByRole('link', { name: 'Close' })
    // jsdom cannot load another page; only the editor's reaction matters here.
    back.addEventListener('click', (event) => event.preventDefault())
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    back.dispatchEvent(click)
    expect(
      screen.queryByRole('dialog', { name: 'Save your changes?' })
    ).not.toBeInTheDocument()
  })

  it('leaves without asking when only a discovered privacy link was filled in (POP-FIX-106)', () => {
    const data = view()
    data.prefilledPrivacy = true
    data.popup.content.values.privacyUrl = 'https://store.example/privacy'
    data.popup.content.sources.privacyUrl = 'site_privacy'
    render(<PopupEditor view={data} />)
    expectSaved()
    const back = screen.getByRole('link', { name: 'Close' })
    back.addEventListener('click', (event) => event.preventDefault())
    back.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true })
    )
    expect(
      screen.queryByRole('dialog', { name: 'Save your changes?' })
    ).not.toBeInTheDocument()
  })

  it('asks before the back arrow throws away edits: keep editing, discard or save', async () => {
    const data = view()
    render(<PopupEditor view={data} />)
    fireEvent.change(screen.getByLabelText('Popup name'), {
      target: { value: 'Edited name' }
    })
    fireEvent.click(screen.getByRole('link', { name: 'Close' }))
    const dialog = screen.getByRole('dialog', { name: 'Save your changes?' })
    expect(mocks.push).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    expect(dialog).not.toBeInTheDocument()
    expect(screen.getByLabelText('Popup name')).toHaveValue('Edited name')

    fireEvent.click(screen.getByRole('link', { name: 'Close' }))
    mocks.save.mockResolvedValueOnce({ revision: 2 })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith('/popups', {
        scroll: false
      })
    )
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Edited name' })
    )
  })

  it('discards edits and their tab backup when the owner chooses Discard', async () => {
    const data = view()
    render(<PopupEditor view={data} />)
    fireEvent.change(screen.getByLabelText('Popup name'), {
      target: { value: 'Throw me away' }
    })
    const scope = {
      popupId: data.popup.id,
      revision: data.popup.revision,
      templateVersion: data.template.version
    }
    await waitFor(() =>
      expect(restorePopupDraft(scope)?.name).toBe('Throw me away')
    )
    fireEvent.click(screen.getByRole('link', { name: 'Close' }))
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(mocks.push).toHaveBeenCalledWith('/popups', {
      scroll: false
    })
    expect(mocks.save).not.toHaveBeenCalled()
    expect(restorePopupDraft(scope)).toBeNull()
  })

  it('stays on the editor when Save fails while leaving', async () => {
    render(<PopupEditor view={view()} />)
    fireEvent.change(screen.getByLabelText('Popup name'), {
      target: { value: 'Edited name' }
    })
    fireEvent.click(screen.getByRole('link', { name: 'Close' }))
    mocks.save.mockResolvedValueOnce({ error: 'Someone else saved first.' })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Someone else saved first.')
    expect(mocks.push).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Popup name')).toHaveValue('Edited name')
  })

  it('labels the preview outside the popup frame', () => {
    render(<PopupEditor view={view()} />)
    const note = screen.getByText('Preview: nothing is sent')
    expect(note.closest('iframe')).toBeNull()
    const frame = document.querySelector('iframe')
    expect(frame?.getAttribute('srcdoc') ?? '').not.toContain(
      'Preview: nothing is sent'
    )
  })
})

describe('who sees it (POP-VISIT-301)', () => {
  it('previews each visitor and changes only that one’s headline', async () => {
    mocks.save.mockResolvedValue({ revision: 2, message: 'Saved' })
    const v = view()
    render(<PopupEditor view={v} />)
    await waitFor(() => expectSaved())
    const who = screen.getByRole('group', { name: 'Who sees it' })
    expect(who).toHaveTextContent(
      'New visitorCame backBought beforeAbout to leave'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Came back' }))
    expect(
      screen.getByTitle('Welcome popup preview').getAttribute('srcdoc')
    ).toContain('Good to see you again')
    // Looking is not a change.
    expectSaved()
    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }))
    fireEvent.change(screen.getByLabelText('Headline'), {
      target: { value: 'Hello again' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save for later' }))
    await waitFor(() => expect(mocks.save).toHaveBeenCalled())
    const { content } = mocks.save.mock.calls[0]![0]
    expect(content.visitors).toEqual({ headings: { returning: 'Hello again' } })
    expect(content.values.heading).toBe(v.popup.content.values.heading)
  })

  it('can say the same to everyone', () => {
    render(<PopupEditor view={view()} />)
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    fireEvent.click(
      screen.getByRole('button', { name: 'Same words for every visitor' })
    )
    expect(
      screen.queryByRole('group', { name: 'Who sees it' })
    ).not.toBeInTheDocument()
  })
})

describe('the split layout (POP-SPLIT-001)', () => {
  it('lists its pages, each with its own settings', () => {
    const style = splitStyles[0]!
    const v = view()
    v.template.compiled = compileTemplate({
      html: style.html,
      css: style.css,
      schema: parseSchema(style.schema)
    }).compiled
    v.popup.content = parseContent({ sms: { enabled: true } }).content
    render(<PopupEditor view={v} />)
    expect(
      screen
        .getAllByRole('tab')
        .map((t) => t.textContent)
        .filter((t) => t !== 'Button')
    ).toEqual(['Game', 'Reward', 'Email', 'Phone', 'Thanks'])
    fireEvent.click(screen.getByRole('tab', { name: 'Phone' }))
    expect(screen.getByRole('tab', { name: 'Phone' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
  })
})
