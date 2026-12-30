import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  copyStyle,
  copyStyles,
  exampleMoments,
  pickedVoice,
  type CopyStyle
} from './styles'
import { writingStyle, writingStyleRule } from './writer'

const all: readonly CopyStyle[] = copyStyles

describe('Copy styles (COPY-STYLE-001)', () => {
  it('shows every style with the same four emails, all different', () => {
    expect(new Set(all.map((s) => s.key)).size).toBe(all.length)
    expect(new Set(all.map((s) => s.voice)).size).toBe(all.length)
    for (const { key } of exampleMoments) {
      const subjects = all.map((s) => s.examples[key].subject)
      expect(new Set(subjects).size).toBe(all.length)
      for (const s of all) {
        const { subject, headline, body, button } = s.examples[key]
        expect(subject.length).toBeLessThanOrEqual(60)
        for (const text of [headline, button, ...body])
          expect(text.trim()).toBe(text)
        expect(body.length).toBeGreaterThan(0)
      }
    }
  })

  it('writes the examples without dashes, shouting or a promise of results', () => {
    for (const s of all)
      expect(JSON.stringify(s)).not.toMatch(
        /[—–]|!{2,}|\b\d+% more\b|\b(?:open|click) rate|revenue/i
      )
  })

  it('keeps the first three voices as stores saved them', () => {
    // Stores picked these before COPY-STYLE-001: a changed text would read
    // as "My own words" there.
    expect(copyStyle('plain')!.voice).toBe(
      'Plain and direct. Short sentences, everyday words and exact facts. No hype, no jokes and no filler.'
    )
    expect(copyStyle('warm')!.voice).toBe(
      'Warm and personal, like a note from a friend. Kind, calm and honest, with small details from daily life. Never pushy.'
    )
    expect(copyStyle('funny')!.voice).toBe(
      'Playful and light. Short jokes about everyday life, never about the customer. The product facts stay serious and exact.'
    )
  })

  it('gives the writers the whole style, and never its examples', () => {
    for (const s of all) {
      expect(pickedVoice(s.voice)).toBe(s.key)
      const given = writingStyle(` ${s.voice} `)!
      expect(given).toMatchObject({
        name: s.name,
        do: s.does,
        never: s.never,
        rule: writingStyleRule
      })
      const text = JSON.stringify(given)
      for (const { key } of exampleMoments)
        expect(text).not.toContain(s.examples[key].body[0])
    }
  })

  it('gives his own words as he wrote them, and nothing when he has none', () => {
    expect(writingStyle('Calm, like a quiet Sunday')).toEqual({
      name: 'The owner’s own words',
      sounds: 'Calm, like a quiet Sunday',
      rule: writingStyleRule
    })
    expect(writingStyle('  ')).toBeNull()
    expect(writingStyle(null)).toBeNull()
  })

  it('is named in every playbook Claude writes from', () => {
    for (const file of [
      'features/client-design/playbook.ts',
      'features/journey/step.ts',
      'features/journey/text-step.ts'
    ])
      expect(readFileSync(file, 'utf8')).toContain('writing_style')
  })
})
