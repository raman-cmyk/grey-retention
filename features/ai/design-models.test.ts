import { describe, expect, it } from 'vitest'
import { designModelOptions, resolveDesignChoices } from './design-models'

describe('design models', () => {
  it('uses the admin choice, then the deployment setting, then the default', () => {
    const choices = resolveDesignChoices(
      [
        {
          step: 'design_inspector',
          model: 'gemini-4-carbon',
          reasoning: 'high'
        }
      ],
      {
        GEMINI_REPLICA_MODEL: 'gemini-3.8-flash'
      } as unknown as NodeJS.ProcessEnv
    )
    expect(choices.design_inspector).toEqual({
      model: 'gemini-4-carbon',
      reasoning: 'high',
      source: 'admin'
    })
    expect(choices.reference_design).toEqual({
      model: 'gemini-3.8-flash',
      reasoning: 'high',
      source: 'setting'
    })
    expect(choices.reference_repair).toMatchObject({
      model: 'gemini-3.8-flash',
      source: 'setting'
    })
    expect(choices.photo_tagger).toEqual({
      model: 'gemini-3.5-flash-lite',
      reasoning: 'none',
      source: 'default'
    })
  })

  it('ignores a saved model that is no longer priced, or a bad row', () => {
    const choices = resolveDesignChoices(
      [
        {
          step: 'reference_design',
          model: 'gemini-retired',
          reasoning: 'high'
        },
        { step: 'nonsense', model: 'gemini-4-neon', reasoning: 'high' },
        null
      ],
      {} as NodeJS.ProcessEnv
    )
    expect(choices.reference_design).toEqual({
      model: 'gemini-4-neon',
      reasoning: 'high',
      source: 'default'
    })
  })

  it('offers every priced Gemini model with its price', () => {
    expect(designModelOptions()).toContainEqual({
      model: 'gemini-4-carbon',
      inputPerMillion: 4,
      outputPerMillion: 20
    })
  })
})
