import { describe, expect, it } from 'vitest'
import { boundedMcpResult } from './mcp-summary'
describe('bounded account evidence', () => {
  it('keeps a complete small definition and explicitly marks omitted data in a large one', () => {
    const small = {
      data: {
        id: 'flow',
        definition: {
          actions: Array.from({ length: 11 }, (_, i) => ({
            id: String(i),
            status: 'draft'
          }))
        }
      }
    }
    expect(boundedMcpResult(small)).toBe(small)
    const large = {
      data: Array.from({ length: 200 }, (_, i) => ({
        id: String(i),
        name: 'A resource with a long name '.repeat(20)
      }))
    }
    const result = boundedMcpResult(large, 8000)
    expect(result).toMatchObject({
      partial: true,
      omitted: expect.arrayContaining(['result.data'])
    })
    expect(JSON.stringify(result).length).toBeLessThanOrEqual(8000)
    expect(() => JSON.parse(JSON.stringify(result))).not.toThrow()
  })
})
