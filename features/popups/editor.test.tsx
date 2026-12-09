import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({ edit: vi.fn() }))
vi.mock('./edit-action', () => ({ editPopup: mocks.edit }))
vi.mock('./actions', () => ({
  brandStyleReset: vi.fn(),
  duplicateBrandPopup: vi.fn(),
  publishBrandPopup: vi.fn(),
  saveBrandPopup: vi.fn(),
  setBrandPopupStatus: vi.fn()
}))
import { PopupEditor } from './editor'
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
    photos: [],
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
describe('popup studio', () => {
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
    fireEvent.click(screen.getByRole('tab', { name: 'Edit details' }))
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
    fireEvent.click(screen.getByRole('tab', { name: 'Edit details' }))
    expect(screen.getByLabelText('Question 1')).toBeDisabled()
  })
})
