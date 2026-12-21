import { describe, expect, it } from 'vitest'
import { applyDraftRevision, draftRevisionSchema } from './draft-revision'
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
    const edits = applyDraftRevision({} as never, parsed)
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
})
