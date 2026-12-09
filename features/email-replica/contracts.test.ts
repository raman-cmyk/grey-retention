import { describe, it, expect } from 'vitest'
import { replicaOutputSchema, replicaCheckpointSchema } from './contracts'
const output = (text: string) => ({
  subject: 'Your daily collection',
  preview: 'Find your next staple',
  sections: Array.from({ length: 4 }, (_, i) => ({
    ordinal: i + 1,
    purpose: 'Story',
    html: `<p>${text}</p>`
  })),
  limitations: []
})
describe('full email response bounds', () => {
  it('accepts ordinary full-email markup larger than 12 KB and retains every section in a repair checkpoint', () => {
    const value = output('Brand story '.repeat(550))
    expect(JSON.stringify(value).length).toBeGreaterThan(12000)
    expect(replicaOutputSchema.parse(value).sections).toHaveLength(4)
    const checkpoint = replicaCheckpointSchema.parse({
      request: {
        source: 'library',
        id: '00000000-0000-4000-8000-000000000001',
        title: 'Your campaign',
        brief: 'Use this layout',
        plannedDate: null
      },
      attempt: 1,
      candidate: value
    })
    expect(checkpoint.candidate?.sections[3]?.html).toBe(
      value.sections[3]?.html
    )
  })
  it('measures the bound in UTF-8 bytes, including multibyte text', () => {
    expect(
      replicaOutputSchema.safeParse(output('a'.repeat(5000))).success
    ).toBe(true)
    expect(
      replicaOutputSchema.safeParse(output('अ'.repeat(5000))).success
    ).toBe(false)
  })
})
