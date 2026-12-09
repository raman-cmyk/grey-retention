import { describe, expect, it } from 'vitest'
import { displayOnlyPatch } from './display-agent'
import { parseContent } from './content'

const patch = {
  message: 'Wait before showing.',
  values: {},
  design: {},
  questions: null,
  display: { delaySeconds: 8 }
}
describe('display optimization scope', () => {
  it('accepts timing only, refuses content, targeting and unsupported display keys', () => {
    expect(displayOnlyPatch(patch)).toBe(true)
    for (const extra of [
      { values: { heading: 'Changed' } },
      { display: { include: [] } },
      { display: { devices: 'all' } },
      { display: { mode: 'ai' } },
      { display: {} },
      { questions: [] }
    ]) {
      expect(displayOnlyPatch({ ...patch, ...extra })).toBe(false)
    }
  })
  it('round trips either mode and preserves legacy defaults', () => {
    for (const mode of ['ai', 'manual']) {
      const result = parseContent({ display: { mode, delaySeconds: 9 } })
      expect(result.problems).toEqual([])
      expect(result.content.display.mode).toBe(mode)
      expect(parseContent(result.content).content).toEqual(result.content)
    }
    expect(parseContent({}).content.display.delaySeconds).toBe(5)
    expect(parseContent({ display: { mode: 'unknown' } }).problems).not.toEqual(
      []
    )
  })
})
