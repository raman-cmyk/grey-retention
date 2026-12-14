import { describe, expect, it } from 'vitest'
import { parseExampleForm, parseExampleId } from './example-fields'

const form = (values: Record<string, string>) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(values)) f.set(k, v)
  return f
}

describe('parseExampleForm (BDI-002)', () => {
  it('accepts a like without a reason and tidies the reason', () => {
    expect(
      parseExampleForm(form({ message: 'MsgA01', verdict: 'like' }))
    ).toEqual({
      messageId: 'MsgA01',
      verdict: 'like',
      reason: ''
    })
    expect(
      parseExampleForm(
        form({ message: 'MsgA01', verdict: 'never', reason: ' Too\n loud ' })
      )
    ).toEqual({ messageId: 'MsgA01', verdict: 'never', reason: 'Too loud' })
  })

  it('answers each mistake in words', () => {
    expect(
      parseExampleForm(form({ message: 'bad id', verdict: 'like' }))
    ).toEqual({
      error: 'Pick an email your store sent.'
    })
    expect(
      parseExampleForm(form({ message: 'MsgA01', verdict: 'love' }))
    ).toEqual({
      error: 'Say whether you like it or never want it again.'
    })
    expect(
      parseExampleForm(
        form({ message: 'MsgA01', verdict: 'never', reason: 'no' })
      )
    ).toEqual({
      error: 'Say in a few words why you never want an email like it.'
    })
    expect(
      parseExampleForm(
        form({ message: 'MsgA01', verdict: 'like', reason: 'a'.repeat(501) })
      )
    ).toEqual({ error: 'Keep the reason under 500 characters.' })
  })
})

describe('parseExampleId', () => {
  it('takes only an example id', () => {
    expect(
      parseExampleId(form({ id: '00000000-0000-4000-8000-000000000001' }))
    ).toBe('00000000-0000-4000-8000-000000000001')
    expect(parseExampleId(form({ id: 'x' }))).toBeNull()
    expect(parseExampleId(new FormData())).toBeNull()
  })
})
