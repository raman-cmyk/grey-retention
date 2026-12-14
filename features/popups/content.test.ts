import { describe, expect, it } from 'vitest'
import {
  parseContent,
  popupPresentationCopy,
  sendsCodeByEmail,
  showsSuccessCode,
  sourceWords
} from './content'

describe('success code preferences', () => {
  it('keeps existing content unchanged and shows the code by default', () => {
    const { content, problems } = parseContent({})
    expect(content).not.toHaveProperty('success')
    expect(problems).toEqual([])
    expect(showsSuccessCode(content)).toBe(true)
  })

  it.each([true, false])('preserves an explicit showCode=%s', (showCode) => {
    const { content, problems } = parseContent({ success: { showCode } })
    expect(content.success).toEqual({ showCode })
    expect(showsSuccessCode(content)).toBe(showCode)
    expect(problems).toEqual([])
  })

  it.each([null, {}, { showCode: 'false' }, { showCode: 0 }])(
    'reports an invalid preference without disabling existing code delivery (%j)',
    (success) => {
      const { content, problems } = parseContent({ success })
      expect(content).not.toHaveProperty('success')
      expect(problems).toContainEqual({
        field: 'success',
        message: 'Choose whether to show the code after sign-up.'
      })
    }
  )

  const code = {
    mode: 'code',
    codeId: '00000000-0000-4000-8000-000000000001',
    code: 'WELCOME15',
    percent: 15
  }
  const generated = {
    signupHeading: 'Where should we send it?',
    signupBody: 'Enter your email to join the list.',
    successHeading: 'Your reward is ready',
    successBody: 'Use your code at checkout on Field & Co.'
  }

  it('says the code is on its way by email when a code offer hides the code', () => {
    const { content } = parseContent({
      offer: code,
      success: { showCode: false },
      values: generated,
      sources: { successBody: 'brand_name' }
    })
    expect(sendsCodeByEmail(content)).toBe(true)
    expect(popupPresentationCopy(content)).toEqual({
      signupHeading: 'Where should we send your code?',
      signupBody: "Enter your email and we'll send your 15% off code.",
      successHeading: 'Check your inbox',
      successBody:
        'Your 15% off code is on its way. It can take a minute to arrive.'
    })
    // Stored words are untouched; only what the visitor sees changes.
    expect(content.values.successBody).toContain('Use your code')
  })

  it('keeps the generated words when the code is shown on screen', () => {
    const { content } = parseContent({
      offer: code,
      success: { showCode: true },
      values: generated
    })
    expect(sendsCodeByEmail(content)).toBe(false)
    expect(popupPresentationCopy(content)).toEqual(generated)
  })

  it('keeps the plain list words for a popup with no offer', () => {
    const { content } = parseContent({
      success: { showCode: false },
      values: generated,
      sources: { successBody: 'brand_name' }
    })
    expect(sendsCodeByEmail(content)).toBe(false)
    expect(popupPresentationCopy(content)).toEqual({
      signupHeading: 'Join our email list',
      signupBody: 'Enter your email to join the list.',
      successHeading: 'Thanks for signing up',
      successBody: 'We have received your sign-up.'
    })
  })

  it('keeps owner-written words when the code is sent by email', () => {
    const { content } = parseContent({
      offer: code,
      success: { showCode: false },
      values: {
        signupHeading: 'Join the Field & Co club',
        signupBody: 'Your welcome gift arrives by email.',
        successHeading: 'Welcome to the club',
        successBody: 'Thanks for joining Field & Co.'
      },
      sources: {
        signupHeading: 'owner',
        signupBody: 'owner',
        successHeading: 'owner',
        successBody: 'owner'
      }
    })
    expect(popupPresentationCopy(content)).toEqual({
      signupHeading: 'Join the Field & Co club',
      signupBody: 'Your welcome gift arrives by email.',
      successHeading: 'Welcome to the club',
      successBody: 'Thanks for joining Field & Co.'
    })
  })

  it('recognizes an automatically discovered privacy policy source', () => {
    const { content } = parseContent({
      sources: { privacyUrl: 'site_privacy' }
    })
    expect(content.sources.privacyUrl).toBe('site_privacy')
    expect(sourceWords.site_privacy).toBe('Your website’s privacy policy')
  })
})
