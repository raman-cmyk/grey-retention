import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({ edit: vi.fn(), save: vi.fn() }))
vi.mock('./edit-action', () => ({ editPopup: mocks.edit }))
vi.mock('./actions', () => ({
  brandStyleReset: vi.fn(),
  duplicateBrandPopup: vi.fn(),
  publishBrandPopup: vi.fn(),
  saveBrandPopup: mocks.save,
  setBrandPopupStatus: vi.fn()
}))
import { PopupEditor } from './editor'
import { popupCodeChoice, popupTeaserChoice } from './editor-chat'
import { compileTemplate } from './compile'
import { parseContent } from './content'
import type { PopupEditorView } from './page-model'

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
    canEdit: true
  }) as unknown as PopupEditorView
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
beforeEach(() => {
  vi.clearAllMocks()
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
    fireEvent.click(screen.getByRole('tab', { name: 'Display' }))
    const teaser = screen.getByRole('combobox', { name: 'Teaser' })
    fireEvent.change(teaser, { target: { value: 'none' } })
    expect(
      screen.queryByRole('tab', { name: 'Teaser' })
    ).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Teaser text')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Teaser position')).not.toBeInTheDocument()
    expect(screen.getByText(/Closing it leaves no floating tab/)).toBeVisible()
    fireEvent.click(screen.getByRole('radio', { name: 'Manual' }))
    expect(teaser).toHaveValue('none')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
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
    fireEvent.click(screen.getByRole('tab', { name: 'Display' }))
    const teaser = screen.getByRole('combobox', { name: 'Teaser' })
    fireEvent.change(teaser, { target: { value: 'none' } })
    fireEvent.change(teaser, { target: { value: 'before_and_after' } })
    expect(screen.getByLabelText('Teaser text')).toHaveValue('Open my reward')
    expect(screen.getByLabelText('Teaser position')).toHaveValue('bottom_right')
    expect(screen.getByLabelText('Teaser shape')).toHaveValue('rectangle')
    expect(
      screen.getByLabelText('Allow visitors to dismiss the teaser')
    ).toBeChecked()
    expect(screen.getByRole('tab', { name: 'Teaser' })).toBeVisible()
  })
  it('removes a selected teaser through chat without AI and supports undo', () => {
    render(<PopupEditor view={view()} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Teaser' }))
    fireEvent.change(screen.getByLabelText('Describe a popup change'), {
      target: { value: 'Remove the teaser' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send popup change' }))
    expect(mocks.edit).not.toHaveBeenCalled()
    expect(
      screen.queryByRole('tab', { name: 'Teaser' })
    ).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Questions' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    expect(screen.getByTitle('Welcome popup preview')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Undo last change' }))
    expect(screen.getByRole('tab', { name: 'Teaser' })).toBeVisible()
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
    expect(screen.getByRole('tab', { name: 'Teaser' })).toBeVisible()
    expect(mocks.edit).not.toHaveBeenCalled()
  })
  it('starts with chat and keeps teaser settings and every visitor step reachable', () => {
    render(<PopupEditor view={view()} />)
    expect(screen.getByRole('tab', { name: 'Make changes' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    expect(
      screen.queryByLabelText('Headline', { exact: true })
    ).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Teaser' }))
    expect(
      screen.getByRole('button', { name: 'Reveal your reward' })
    ).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }))
    expect(screen.getByLabelText('Teaser text')).toBeVisible()
    fireEvent.change(screen.getByLabelText('Teaser text'), {
      target: { value: 'Open my offer' }
    })
    expect(screen.getByRole('button', { name: 'Open my offer' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()
    fireEvent.click(screen.getByRole('tab', { name: 'Success' }))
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
  it('discloses native design differences and blocks sample-list publication', () => {
    render(<PopupEditor view={view()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Review & publish' }))
    expect(screen.getByRole('dialog')).toBeVisible()
    expect(screen.getByText(/Native Klaviyo fields/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Publish now' })).toBeDisabled()
  })
  it('allows staff to preview but disables AI and direct edits', () => {
    render(<PopupEditor view={{ ...view(), canEdit: false }} />)
    expect(screen.getByLabelText('Describe a popup change')).toBeDisabled()
    expect(
      screen.queryByRole('button', { name: 'Review & publish' })
    ).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }))
    expect(screen.getByLabelText('Question 1')).toBeDisabled()
    fireEvent.click(screen.getByRole('tab', { name: 'Display' }))
    expect(screen.getByRole('combobox', { name: 'Teaser' })).toBeDisabled()
  })
})

describe('popup chat tools and optimization', () => {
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
    fireEvent.click(screen.getByRole('tab', { name: 'Display' }))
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
    fireEvent.click(screen.getByRole('tab', { name: 'Make changes' }))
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
    fireEvent.click(screen.getByRole('tab', { name: 'Optimize' }))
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
    expect(screen.getByRole('button', { name: 'Saved' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Current' }))
    fireEvent.click(screen.getByRole('button', { name: 'Alternative' }))
    fireEvent.click(screen.getByRole('button', { name: 'Use this version' }))
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()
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
    fireEvent.click(screen.getByRole('tab', { name: 'Optimize' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create alternative' }))
    await screen.findByRole('button', { name: 'Use this version' })
    fireEvent.click(screen.getByRole('tab', { name: 'Make changes' }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }))
    fireEvent.change(screen.getByLabelText('Headline', { exact: true }), {
      target: { value: 'My own headline' }
    })
    fireEvent.click(screen.getByRole('tab', { name: 'Optimize' }))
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
    fireEvent.click(screen.getByRole('tab', { name: 'Display' }))
    fireEvent.click(screen.getByLabelText('Show teaser', { exact: true }))
    expect(screen.getByRole('tab', { name: 'Display' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    expect(screen.getByRole('tab', { name: 'Teaser' })).toBeInTheDocument()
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
    render(<PopupEditor view={data} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Success' }))
    expect(
      screen.getByLabelText('Show discount code', { exact: true })
    ).toBeChecked()
    fireEvent.change(screen.getByLabelText('Describe a popup change'), {
      target: { value: "Don't show code at the end" }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send popup change' }))
    expect(
      screen.getByLabelText('Show discount code', { exact: true })
    ).not.toBeChecked()
    expect(mocks.edit).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Undo last change' }))
    expect(
      screen.getByLabelText('Show discount code', { exact: true })
    ).toBeChecked()
    fireEvent.click(
      screen.getByLabelText('Show discount code', { exact: true })
    )
    mocks.save.mockResolvedValueOnce({ revision: 2 })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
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
    expect(screen.getByText('Live · Unsaved changes')).toBeInTheDocument()
    mocks.save.mockResolvedValueOnce({ revision: 2 })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(screen.getByText('Live · Unpublished changes')).toBeInTheDocument()
    )
  })

  it('requires a discovered privacy link to be saved before publication', () => {
    const data = view()
    data.prefilledPrivacy = true
    render(<PopupEditor view={data} />)
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()
    expect(screen.getByText('Draft · Unsaved changes')).toBeInTheDocument()
  })
})
