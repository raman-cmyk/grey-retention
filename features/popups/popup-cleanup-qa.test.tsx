import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

vi.mock('server-only', () => ({}))

import { applyBrandStyle } from './brand-values'
import { compileTemplate } from './compile'
import { parseContent, type PopupContent } from './content'
import type { PanelProps } from './panel'
import { LookPanel } from './panel-look'
import { WordsPanel } from './panel-words'
import { popupSteps } from './steps'
import { fromView, inView } from './visitors'
import type { PopupEditorView } from './page-model'

afterEach(cleanup)

const initial = () =>
  parseContent({
    offer: {
      mode: 'code',
      codeId: '00000000-0000-4000-8000-000000000001',
      code: 'WELCOME10',
      percent: 10
    },
    success: { showCode: false },
    values: {
      signupHeading: 'Where should we send your code?',
      successHeading: 'Your reward is ready',
      successBody: 'Use your code at checkout on Meadow.'
    },
    sources: {
      signupHeading: 'brand_name',
      successHeading: 'template_default',
      successBody: 'brand_name'
    },
    questions: [{ text: 'Who is it for?', options: ['Myself', 'A gift'] }]
  }).content

const view = {
  popup: { id: 'popup', content: initial() },
  photos: [],
  fonts: [],
  brandLogo: null,
  template: {
    compiled: compileTemplate({ html: '<h2>Welcome</h2>', css: '' }).compiled
  },
  codes: [],
  maxDiscountPercent: 20,
  lists: [],
  listsAreSample: true,
  listsError: null,
  brandName: 'Meadow'
} as unknown as PopupEditorView

function Panel({
  content: start,
  step = 'success',
  visitor = null,
  over = {},
  panel = 'words',
  seen
}: {
  content: PopupContent
  step?: PanelProps['step']
  visitor?: PanelProps['visitor']
  over?: Partial<PopupEditorView>
  panel?: 'words' | 'look'
  seen?: (content: PopupContent) => void
}) {
  const [draft, setDraft] = useState(start)
  const [page, setPage] = useState(step)
  seen?.(draft)
  const content = inView(draft, visitor)
  const change = (next: PopupContent) =>
    setDraft(fromView(draft, visitor, next))
  const shown = { ...view, ...over }
  const props: PanelProps = {
    content,
    change,
    draft,
    changeDraft: setDraft,
    source: () => 'Your brand',
    readOnly: false,
    setValue: (slot, value) =>
      change({
        ...content,
        values: { ...content.values, [slot]: value },
        sources: { ...content.sources, [slot]: 'owner' }
      }),
    view: shown,
    step: page,
    steps: popupSteps(shown.template.compiled, draft).map((id) => ({
      id,
      label: id
    })),
    goToStep: setPage,
    visitor
  }
  return panel === 'words' ? (
    <WordsPanel {...props} />
  ) : (
    <LookPanel
      {...props}
      dirty={false}
      onUpgrade={() => {}}
      onReset={() => {}}
    />
  )
}

describe('popup cleanup regression review', () => {
  it('resets brand appearance while retaining the latest unsaved behavior and privacy choice', () => {
    const current = initial()
    current.display = {
      ...current.display,
      teaser: false,
      mode: 'manual',
      delaySeconds: 17,
      include: ['/collections/*']
    }
    current.values.privacyUrl = 'https://meadow.example/my-policy'
    current.sources.privacyUrl = 'owner'
    current.origins = ['https://meadow.example']
    current.list = { id: 'OWNER', name: 'My list', optIn: 'double' }
    current.sms = { enabled: true }
    const before = structuredClone(current)
    const fresh = parseContent({
      values: {
        heading: 'New brand headline',
        primary: '#153525',
        privacyUrl: 'https://meadow.example/old-policy'
      },
      sources: { heading: 'brand_voice', privacyUrl: 'site_privacy' },
      design: { 'radius.card': 8 }
    }).content
    fresh.fontFaces = [
      {
        family: 'Meadow Sans',
        url: 'https://meadow.example/font.woff2',
        weight: 400,
        italic: false
      }
    ]

    const next = applyBrandStyle(current, fresh)
    expect(next.values.heading).toBe('New brand headline')
    expect(next.values.primary).toBe('#153525')
    expect(next.fontFaces).toEqual(fresh.fontFaces)
    expect(next.design).toEqual(fresh.design)
    expect(next.sources.heading).toBe('brand_voice')
    expect(next.values.privacyUrl).toBe(current.values.privacyUrl)
    expect(next.sources.privacyUrl).toBe('owner')
    expect(next.success).toEqual({ showCode: false })
    expect(next.display).toEqual(current.display)
    expect(next.offer).toEqual(current.offer)
    expect(next.questions).toEqual(current.questions)
    expect(next.list).toEqual(current.list)
    expect(next.sms).toEqual(current.sms)
    expect(next.origins).toEqual(current.origins)
    expect(current).toEqual(before)
  })

  it('does not restore an owner-cleared privacy link or invent its provenance during a reset', () => {
    const current = initial()
    current.values.privacyUrl = ''
    current.sources.privacyUrl = 'owner'
    const fresh = parseContent({
      values: { privacyUrl: 'https://meadow.example/privacy' },
      sources: { privacyUrl: 'site_privacy' }
    }).content
    expect(applyBrandStyle(current, fresh).values.privacyUrl).toBe('')
    expect(applyBrandStyle(current, fresh).sources.privacyUrl).toBe('owner')
    delete current.sources.privacyUrl
    expect(applyBrandStyle(current, fresh).sources.privacyUrl).toBeUndefined()
  })

  it('shows the words of the code’s way to the shopper and lets the owner change them', () => {
    const content = initial()
    const { unmount } = render(<Panel content={content} />)
    expect(screen.getByLabelText('Success headline')).toHaveValue(
      'Check your inbox'
    )
    const text = () => screen.getByLabelText('Success text')
    expect(text()).toHaveValue(
      'Your 10% off code is on its way. It can take a minute to arrive.'
    )
    fireEvent.change(text(), { target: { value: '' } })
    expect(text()).toHaveValue('')
    fireEvent.change(text(), { target: { value: 'Thanks for joining.' } })
    expect(text()).toHaveValue('Thanks for joining.')
    unmount()
    // Shown on screen: the brand's own words.
    render(<Panel content={{ ...content, success: { showCode: true } }} />)
    expect(screen.getByLabelText('Success headline')).toHaveValue(
      'Your reward is ready'
    )
  })

  it('has no field that does nothing on the thank-you page', () => {
    render(<Panel content={initial()} />)
    expect(screen.queryByLabelText('No-thanks link')).toBeNull()
    expect(screen.queryByLabelText('How visitors get the code')).toBeNull()
  })

  it('keeps list, consent, privacy and phone out of the words', () => {
    render(<Panel content={initial()} step="signup" />)
    expect(screen.getByLabelText('Signup headline')).toHaveValue(
      'Where should we send your code?'
    )
    expect(
      screen
        .getAllByRole('textbox')
        .map((field) =>
          field.closest('[data-popup-field]')?.getAttribute('data-popup-field')
        )
    ).toEqual([
      'signupHeading',
      'signupBody',
      'emailLabel',
      'submitLabel',
      'dismissLabel'
    ])
  })
})

describe('typing words (POP-EDIT-001)', () => {
  it('never leaves a button blank, and puts back what it said and where that came from', () => {
    let now = initial()
    render(
      <Panel content={now} step="signup" seen={(content) => (now = content)} />
    )
    const button = screen.getByLabelText('Button')
    fireEvent.focus(button)
    fireEvent.change(button, { target: { value: '' } })
    expect(screen.getByRole('alert')).toHaveTextContent('cannot be empty')
    fireEvent.blur(button)
    expect(button).toHaveValue('Sign me up')
    expect(now.sources.submitLabel).toBeUndefined()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps the caret where the owner types', () => {
    render(<Panel content={initial()} step="signup" />)
    const field = screen.getByLabelText<HTMLTextAreaElement>('Signup headline')
    field.focus()
    const typed = 'Where XX should we send your code?'
    // As a browser does: the text and the caret first, then the event.
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value'
    )!.set!.call(field, typed)
    field.setSelectionRange(8, 8)
    fireEvent.input(field)
    expect(field).toHaveValue(typed)
    expect(field.selectionStart).toBe(8)
  })

  it('shows one headline for another visitor, and GROS’s own words behind it', () => {
    let now = initial()
    now.questions = []
    render(
      <Panel
        content={now}
        step="signup"
        visitor="returning"
        seen={(content) => (now = content)}
      />
    )
    expect(screen.getAllByRole('textbox')).toHaveLength(1)
    const field = screen.getByLabelText('Headline')
    expect(field).toHaveValue('Still thinking? 10% off is waiting')
    fireEvent.change(field, { target: { value: '' } })
    expect(field).toHaveValue('')
    expect(field).toHaveAttribute(
      'placeholder',
      'Still thinking? 10% off is waiting'
    )
    fireEvent.change(field, { target: { value: 'Hello again' } })
    expect(now.visitors?.headings).toEqual({ returning: 'Hello again' })
  })
})

describe('the questions (POP-EDIT-001)', () => {
  it('gives every answer its own field, with commas as plain words', () => {
    let now = initial()
    render(
      <Panel content={now} step="ask" seen={(content) => (now = content)} />
    )
    fireEvent.change(screen.getByLabelText('Question 1, answer 1'), {
      target: { value: 'Me, myself' }
    })
    fireEvent.click(
      screen.getByRole('button', { name: 'Add an answer to question 1' })
    )
    expect(screen.getByLabelText('Question 1, answer 3')).toHaveFocus()
    // An empty answer is not in the popup.
    expect(now.questions[0]!.options).toEqual(['Me, myself', 'A gift'])
    fireEvent.change(screen.getByLabelText('Question 1, answer 3'), {
      target: { value: 'Both' }
    })
    expect(now.questions[0]!.options).toEqual(['Me, myself', 'A gift', 'Both'])
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove answer 2 of question 1' })
    )
    expect(now.questions[0]!.options).toEqual(['Me, myself', 'Both'])
  })

  it('keeps a half-written question, says it is not in yet, and can reorder', () => {
    let now = initial()
    const seen = (content: PopupContent) => (now = content)
    const { unmount } = render(<Panel content={now} step="ask" seen={seen} />)
    fireEvent.click(screen.getByRole('button', { name: 'Add a question' }))
    fireEvent.change(screen.getByLabelText('Question 2'), {
      target: { value: 'How often?' }
    })
    expect(screen.getByText(/Not in the popup yet/)).toBeVisible()
    expect(now.questions).toHaveLength(1)
    // Another part of the editor, and back.
    unmount()
    render(<Panel content={now} step="ask" seen={seen} />)
    expect(screen.getByLabelText('Question 2')).toHaveValue('How often?')
    fireEvent.change(screen.getByLabelText('Question 2, answer 1'), {
      target: { value: 'Daily' }
    })
    fireEvent.change(screen.getByLabelText('Question 2, answer 2'), {
      target: { value: 'Weekly' }
    })
    expect(now.questions).toHaveLength(2)
    // The other question is folded to one line.
    expect(
      screen.getByRole('button', { name: 'Open question 1: Who is it for?' })
    ).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Move question 2 up' }))
    expect(now.questions.map((q) => q.text)).toEqual([
      'How often?',
      'Who is it for?'
    ])
  })

  it('leaves for the first page when the last question goes, and can start again', () => {
    let now = initial()
    render(
      <Panel content={now} step="signup" seen={(content) => (now = content)} />
    )
    expect(screen.queryByRole('button', { name: 'Add questions' })).toBeNull()
    cleanup()
    now.questions = []
    render(
      <Panel content={now} step="signup" seen={(content) => (now = content)} />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Add questions' }))
    expect(now.questions).toHaveLength(3)
    expect(screen.getByLabelText('Question 1')).toBeVisible()
  })
})

describe('the look (POP-EDIT-001)', () => {
  const walk = 'https://meadow.example/walk.jpg'
  const photos = [{ url: walk, alt: 'Walk', focus: { x: 40, y: 20 } }]

  it('opens no window by itself and marks the picture in use', () => {
    let now = initial()
    render(
      <Panel
        content={now}
        panel="look"
        over={{ photos }}
        seen={(content) => (now = content)}
      />
    )
    expect(screen.queryByRole('dialog')).toBeNull()
    const photo = screen.getByRole('button', { name: 'Use image 1: Walk' })
    fireEvent.click(photo)
    expect(photo).toHaveAttribute('aria-pressed', 'true')
    expect(now.imageFocus).toEqual({ url: walk, x: 40, y: 20 })
    fireEvent.click(screen.getByRole('button', { name: 'Remove picture' }))
    expect(now.values.image).toBe('')
  })

  it('takes a pasted https link only', () => {
    let now = initial()
    render(
      <Panel content={now} panel="look" seen={(content) => (now = content)} />
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Paste a picture link' })
    )
    const link = screen.getByLabelText('Image link')
    fireEvent.change(link, { target: { value: 'http://meadow.example/a.jpg' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use' }))
    expect(screen.getByRole('alert')).toHaveTextContent('https://')
    fireEvent.change(link, { target: { value: ` ${walk} ` } })
    fireEvent.click(screen.getByRole('button', { name: 'Use' }))
    expect(now.values.image).toBe(walk)
  })

  it('fixes button text nobody can read, and refuses a code that is no color', () => {
    let now = initial()
    now.values.primary = '#ffe08a'
    render(
      <Panel content={now} panel="look" seen={(content) => (now = content)} />
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Fix text on main color' })
    )
    expect(now.values.onPrimary).toBe('#111111')
    const code = () => screen.getByLabelText('Main color code')
    fireEvent.change(code(), { target: { value: 'green' } })
    fireEvent.blur(code())
    expect(code()).toHaveValue('#ffe08a')
    fireEvent.change(code(), { target: { value: '0A5' } })
    fireEvent.blur(code())
    expect(now.values.primary).toBe('#00aa55')
  })
})
