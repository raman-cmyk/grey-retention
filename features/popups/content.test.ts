import { describe, expect, it } from 'vitest'
import {
  parseContent,
  popupPresentationCopy,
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

  it('uses neutral generated success words when the code is hidden', () => {
    const { content } = parseContent({
      success: { showCode: false },
      values: {
        signupHeading: 'Where should we send your code?',
        successHeading: 'Your reward is ready',
        successBody: 'Use your code at checkout on Field & Co.'
      },
      sources: { successBody: 'brand_name' }
    })
    expect(popupPresentationCopy(content)).toEqual({
      signupHeading: 'Join our email list',
      successHeading: 'Thanks for signing up',
      successBody: 'We have received your sign-up.'
    })
    expect(content.values.successBody).toContain('Use your code')
  })

  it('keeps explicitly authored success words', () => {
    const { content } = parseContent({
      success: { showCode: false },
      values: {
        signupHeading: 'Join the Field & Co club',
        successHeading: 'Welcome to the club',
        successBody: 'Thanks for joining Field & Co.'
      },
      sources: {
        signupHeading: 'owner',
        successHeading: 'owner',
        successBody: 'owner'
      }
    })
    expect(popupPresentationCopy(content)).toEqual({
      signupHeading: 'Join the Field & Co club',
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
