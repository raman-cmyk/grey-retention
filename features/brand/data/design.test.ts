import { describe, expect, it } from 'vitest'
import { parseDesignForm } from './design-fields'
import {
  defaultDesign,
  designChoices,
  designFrom,
  designSummary
} from './design'

/** BDI-003: the owner's design preferences, in words and from a row. */
const form = (values: Record<string, string>) => {
  const data = new FormData()
  for (const [k, v] of Object.entries(values)) data.set(k, v)
  return data
}

describe('design preferences', () => {
  it('reads a row, and the defaults for anything it does not hold', () => {
    expect(designFrom({})).toEqual(defaultDesign)
    expect(
      designFrom({ style: 'words', photos: 'loud', text_emails: 'never' })
    ).toEqual({ style: 'words', photos: 'auto', textEmails: 'never' })
  })

  it('says the choices in one line, and nothing when GROS chooses', () => {
    expect(designSummary(defaultDesign)).toBe('')
    expect(
      designSummary({ style: 'pictures', photos: 'framed', textEmails: 'auto' })
    ).toBe('Pictures first, main photo with space around it')
  })

  it('names the assistant in “Let … choose”', () => {
    const c = designChoices('Ava')
    expect(c.style[0]).toEqual(['auto', 'Let Ava choose'])
    expect(c.textEmails[0]![1]).toMatch(/^Ava may plan some/)
  })

  it('checks the form the way the command does', () => {
    expect(
      parseDesignForm(
        form({
          style: 'words',
          photos: 'full',
          textEmails: 'never',
          revision: '3'
        })
      )
    ).toEqual({
      style: 'words',
      photos: 'full',
      textEmails: 'never',
      revision: 3
    })
    expect(
      parseDesignForm(
        form({
          style: 'words',
          photos: 'full',
          textEmails: 'never',
          revision: '-1'
        })
      )
    ).toHaveProperty('error')
    expect(
      parseDesignForm(
        form({ style: 'loud', photos: 'full', textEmails: 'auto' })
      )
    ).toEqual({ error: 'Pick one answer for each question, then save again.' })
    expect(parseDesignForm(form({}))).toHaveProperty('error')
  })
})
