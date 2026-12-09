import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

vi.mock('server-only', () => ({}))

import { applyBrandStyle } from './brand-values'
import { compileTemplate } from './compile'
import { parseContent, type PopupContent } from './content'
import { StepSettings } from './editor-settings'
import type { PopupEditorView } from './page-model'
import { slotDefaults } from './slots'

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

function Settings({
  content: start,
  step = 'success'
}: {
  content: PopupContent
  step?: string
}) {
  const [content, setContent] = useState(start)
  return (
    <StepSettings
      content={content}
      change={setContent}
      source={() => 'Your brand'}
      readOnly={false}
      setValue={(slot, value) =>
        setContent((current) => ({
          ...current,
          values: { ...current.values, [slot]: value },
          sources: { ...current.sources, [slot]: 'owner' }
        }))
      }
      step={step}
      view={view}
      name="Welcome popup"
      setName={() => {}}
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

  it('edits the displayed neutral success text and restores generated copy when showing the code again', () => {
    const content = initial()
    render(<Settings content={content} />)
    expect(screen.getByLabelText('Success headline')).toHaveValue(
      slotDefaults.successHeading
    )
    expect(screen.getByLabelText('Success text')).toHaveValue(
      slotDefaults.successBody
    )
    expect(
      screen.getByLabelText('Show discount code after sign-up')
    ).not.toBeChecked()
    fireEvent.change(screen.getByLabelText('Success text'), {
      target: { value: 'Thanks for joining Meadow.' }
    })
    expect(screen.getByLabelText('Success text')).toHaveValue(
      'Thanks for joining Meadow.'
    )
    fireEvent.click(screen.getByLabelText('Show discount code after sign-up'))
    expect(screen.getByLabelText('Success headline')).toHaveValue(
      'Your reward is ready'
    )
    expect(screen.getByLabelText('Success text')).toHaveValue(
      'Thanks for joining Meadow.'
    )
    expect(content.values.successBody).toBe(
      'Use your code at checkout on Meadow.'
    )
  })

  it('shows the effective signup headline when a generated code is hidden', () => {
    render(<Settings content={initial()} step="signup" />)
    expect(screen.getByLabelText('Signup headline')).toHaveValue(
      'Join our email list'
    )
    fireEvent.change(screen.getByLabelText('Signup headline'), {
      target: { value: 'Join the Meadow club' }
    })
    expect(screen.getByLabelText('Signup headline')).toHaveValue(
      'Join the Meadow club'
    )
  })

  it('preserves owner-written success copy and does not offer a code switch with no offer', () => {
    const content = initial()
    content.offer = { mode: 'none' }
    content.values.successBody = 'Welcome to the Meadow club.'
    content.sources.successBody = 'owner'
    render(<Settings content={content} />)
    expect(screen.getByLabelText('Success text')).toHaveValue(
      'Welcome to the Meadow club.'
    )
    expect(
      screen.queryByLabelText('Show discount code after sign-up')
    ).not.toBeInTheDocument()
  })
})
