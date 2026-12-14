import { describe, expect, it } from 'vitest'
import {
  exampleUses,
  maxWriterExamples,
  sentChoices,
  writerExamples,
  type EmailExample
} from './examples'

/** BDI-002: what the writers and the picker get from the examples. */
const example = (
  ref: string,
  verdict: 'like' | 'never',
  reason = 'Because'
): EmailExample => ({
  id: `id-${ref}`,
  ref,
  subject: `Subject ${ref}`,
  sentAt: '2026-11-01T10:00:00Z',
  verdict,
  reason
})

describe('writerExamples', () => {
  it('keeps only emails of the history the writer reads', () => {
    expect(
      writerExamples(
        [
          example('A', 'like'),
          example('B', 'never', 'Too loud'),
          example('C', 'like')
        ],
        new Set(['A', 'B'])
      )
    ).toEqual({
      likes: [{ subject: 'Subject A', why: 'Because' }],
      never: [{ subject: 'Subject B', why: 'Too loud' }]
    })
  })

  it('gives nothing when none fits, and caps each kind', () => {
    expect(writerExamples([example('A', 'like')], new Set())).toBeNull()
    const many = Array.from({ length: 12 }, (_, i) => example(`M${i}`, 'like'))
    const ids = new Set(many.map((e) => e.ref))
    expect(writerExamples(many, ids)!.likes).toHaveLength(maxWriterExamples)
  })

  it('drops a never-again with no reason, and puts each reason on one line', () => {
    expect(
      writerExamples(
        [
          example('A', 'never', '  '),
          example('B', 'like', ' Warm\n  and short ')
        ],
        new Set(['A', 'B'])
      )
    ).toEqual({
      likes: [{ subject: 'Subject B', why: 'Warm and short' }],
      never: []
    })
  })
})

describe('exampleUses', () => {
  it('says which examples the writers read, and why not', () => {
    const likes = Array.from({ length: 9 }, (_, i) => example(`L${i}`, 'like'))
    const all = [
      example('Old', 'like'),
      ...likes,
      example('N', 'never', '\t\n ')
    ]
    const ids = new Set(all.map((e) => e.ref).filter((r) => r !== 'Old'))
    expect(exampleUses(all, ids)).toEqual([
      'gone',
      ...Array(maxWriterExamples).fill('used'),
      'over',
      'noReason'
    ])
    // The writer gets exactly the used ones.
    expect(writerExamples(all, ids)!.likes).toHaveLength(maxWriterExamples)
  })

  it('gives the writers a subject without Klaviyo tags', () => {
    const tagged = {
      ...example('T', 'like'),
      subject:
        '{{ first_name|default:"Friend" }}, {% if x %}new{% endif %} linen'
    }
    expect(writerExamples([tagged], new Set(['T']))!.likes[0]!.subject).toBe(
      ', new linen'
    )
    const onlyTag = { ...tagged, subject: '{{ first_name }}' }
    expect(
      writerExamples([onlyTag], new Set(['T']))!.likes[0]!.subject
    ).toBeNull()
  })
})

describe('sentChoices', () => {
  it('lists emails with a subject, newest first, each once', () => {
    expect(
      sentChoices([
        { id: 'A', subject: 'Older', sentAt: '2026-10-01T10:00:00Z' },
        { id: 'B', subject: null, sentAt: '2026-12-01T10:00:00Z' },
        { id: 'C', subject: '  Newer  ', sentAt: '2026-11-01T10:00:00Z' },
        { id: 'A', subject: 'Older', sentAt: '2026-10-01T10:00:00Z' }
      ])
    ).toEqual([
      { id: 'C', subject: 'Newer', sentAt: '2026-11-01T10:00:00Z' },
      { id: 'A', subject: 'Older', sentAt: '2026-10-01T10:00:00Z' }
    ])
  })
})
