import { describe, expect, it } from 'vitest'
import {
  applyDraftRevision,
  draftRevisionSchema,
  readDraftRevision
} from './draft-revision'
import { draftRevisionOutput } from './copy-prompt'

const line = (position: number) => ({
  target: 'line' as const,
  position,
  text: `Line ${position}, rewritten warmer.`
})

describe('design conversation revisions', () => {
  it('accepts a whole-email rewrite up to the 80 editable lines', () => {
    const changes = Array.from({ length: 80 }, (_, i) => line(i))
    const parsed = draftRevisionSchema.parse({
      reply: 'I rewrote every line in a warmer voice.',
      changes,
      next: null
    })
    const edits = applyDraftRevision({} as never, { ...parsed, next: null })
    expect(edits.copy).toHaveLength(80)
    expect(
      draftRevisionSchema.safeParse({
        reply: 'Too many',
        changes: [...changes, line(0)],
        next: null
      }).success
    ).toBe(false)
  })
  it('tells the model the same limit the server enforces', () => {
    expect(draftRevisionOutput.definition.properties.changes.maxItems).toBe(80)
  })
  it('keeps the usable part of an answer that is not perfect', () => {
    const read = readDraftRevision(
      {
        reply: 'x'.repeat(700),
        changes: [
          { target: 'subject', position: 0, text: 'A calmer start' },
          { target: 'line', position: 0, text: 'Fits' },
          { target: 'line', position: 9, text: 'No such line' },
          { target: 'image', position: 1, text: 'Not a change' }
        ],
        next: 'something else'
      },
      new Set([0])
    )
    expect(read?.reply).toHaveLength(600)
    expect(read?.changes.map(({ target }) => target)).toEqual([
      'subject',
      'line'
    ])
    expect(read?.next).toBeNull()
  })
  it('shows no answer that promises a change it does not have', () => {
    const lost = { target: 'line', position: 9, text: 'No such line' }
    expect(
      readDraftRevision(
        { reply: 'Done.', changes: [lost], next: null },
        new Set()
      )
    ).toBeNull()
    expect(readDraftRevision({ fixture: true }, new Set())).toBeNull()
  })
  it('replaces an earlier picture in the same place', () => {
    const picture = (position: number, to: string) => ({
      position,
      to: `https://shop.example/${to}.jpg`,
      alt: to
    })
    const edits = applyDraftRevision(
      { images: [picture(3, 'old'), picture(1, 'first')] } as never,
      { reply: 'x', changes: [], next: null, pictures: [picture(3, 'new')] }
    )
    expect(edits.images?.map(({ alt }) => alt)).toEqual(['first', 'new'])
  })
})
