import { it, expect } from 'vitest'
import { cloneProviderSchema } from './clone-provider-schema'
import { measuredReferenceAnalysisSchema } from './clone-reference-analysis-schema'
it('keeps required structure and removes provider grammar bounds while application checks stay strict', () => {
  const schema = cloneProviderSchema(
    measuredReferenceAnalysisSchema.toJSONSchema()
  )
  const json = JSON.stringify(schema)
  expect(json).not.toMatch(
    /maxItems|minItems|pattern|maximum|minimum|maxLength|\$schema/
  )
  expect(schema.required).toContain('elements')
  expect(json).toContain('connector_arrow')
  expect(measuredReferenceAnalysisSchema.safeParse({}).success).toBe(false)
})
it('preserves property names and nullable primitive types', () => {
  expect(
    cloneProviderSchema({
      type: 'object',
      properties: {
        maximum: { anyOf: [{ type: 'string', maxLength: 3 }, { type: 'null' }] }
      },
      required: ['maximum']
    })
  ).toEqual({
    type: 'object',
    properties: { maximum: { type: ['string', 'null'] } },
    required: ['maximum']
  })
})
