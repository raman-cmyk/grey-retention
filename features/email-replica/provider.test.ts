// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { replicaProviderEnv, replicaProviderCall } from './provider'
import { aiSetup } from '@/features/ai/setup'
import type { AiCall } from '@/features/agents/runtime'
import { geminiEstimateMicro } from '@/lib/providers/gemini-pricing'
import { geminiOutputTokens } from '@/lib/providers/gemini'
import { referenceDesignBudget } from './budget'
import { designStepDefaults } from '@/features/ai/design-models'

const env = (values: Record<string, string>) => values as NodeJS.ProcessEnv
const connected = env({
  GEMINI_API_KEY: 'synthetic-gemini',
  OPENAI_API_KEY: 'synthetic-openai'
})
const call: Parameters<AiCall>[0] = {
  tenantId: '00000000-0000-4000-8000-000000000001',
  callerKey: 'replica:fixture',
  purpose: 'copy',
  request: {
    system: 'Correct the saved candidate.',
    user: 'Fixture HTML and validation findings',
    maxOutputTokens: 10000,
    temperature: 0.2,
    responseKind: 'json',
    images: [{ mediaType: 'image/jpeg', base64: 'aW1hZ2VmaXh0dXJl' }]
  }
}

describe('dedicated replica provider selection', () => {
  it('uses the default design model without changing global strategy settings', () => {
    const settings = { ...connected, GEMINI_PLAN_MODEL: 'gemini-3.8-flash' }
    const selected = replicaProviderEnv('plan', false, settings)
    for (const purpose of ['label', 'copy', 'plan', 'review'] as const)
      expect(aiSetup(purpose, selected)).toMatchObject({
        ready: true,
        provider: 'gemini',
        model: 'gemini-4-neon'
      })
    expect(settings.GEMINI_PLAN_MODEL).toBe('gemini-3.8-flash')
  })
  it('does not switch to a more expensive text provider merely because a key exists', () => {
    const selected = replicaProviderEnv('copy', true, connected)
    expect(aiSetup('copy', selected)).toMatchObject({
      ready: true,
      provider: 'gemini',
      model: 'gemini-4-neon'
    })
    expect(connected.AI_V2_PROVIDER).toBeUndefined()
  })
  it.each([
    env({}),
    { ...connected, GEMINI_COPY_MODEL: 'unpriced-model' },
    { ...connected, AI_DEFAULT_PROVIDER: 'fake' },
    { ...connected, AI_V2_PROVIDER: 'openai' }
  ])(
    'preserves missing, invalid, fake and explicitly selected provider settings',
    (settings) => {
      expect(replicaProviderEnv('copy', true, settings)).toBe(settings)
    }
  )
  it('validates dedicated overrides and allows a separate saved text repair tier', () => {
    const settings = {
      ...connected,
      GEMINI_REPLICA_MODEL: 'gemini-3.8-flash',
      GEMINI_REPLICA_REPAIR_MODEL: 'gemini-3.1-flash-lite'
    }
    expect(
      aiSetup('plan', replicaProviderEnv('plan', false, settings))
    ).toMatchObject({ model: 'gemini-3.8-flash' })
    expect(
      aiSetup('review', replicaProviderEnv('review', true, settings))
    ).toMatchObject({ model: 'gemini-3.1-flash-lite' })
    expect(
      aiSetup(
        'plan',
        replicaProviderEnv('plan', false, {
          ...connected,
          GEMINI_REPLICA_MODEL: 'unpriced-model'
        })
      )
    ).toEqual({ ready: false, provider: 'gemini', reason: 'unsupported_model' })
  })
  it('fits a build, its correction and a phone inspection inside the default design allowance', () => {
    const build = aiSetup('plan', replicaProviderEnv('plan', false, connected))
    const repair = aiSetup('copy', replicaProviderEnv('copy', true, connected))
    if (
      !build.ready ||
      build.provider !== 'gemini' ||
      !repair.ready ||
      repair.provider !== 'gemini'
    )
      throw new Error('Expected the Gemini design models')
    const buildOutput = geminiOutputTokens({
      model: build.model,
      maxOutputTokens: referenceDesignBudget.maxAnswerTokens,
      reasoningEffort: 'high'
    })
    const repairOutput = geminiOutputTokens({
      model: repair.model,
      maxOutputTokens: referenceDesignBudget.maxAnswerTokens,
      reasoningEffort: 'medium'
    })
    expect(buildOutput).toBeGreaterThanOrEqual(14000)
    const inspection = geminiEstimateMicro(
      designStepDefaults.design_inspector.model,
      'x'.repeat(10000),
      geminiOutputTokens({
        model: designStepDefaults.design_inspector.model,
        maxOutputTokens: 2500,
        reasoningEffort: 'medium'
      }),
      7
    )
    const total =
      geminiEstimateMicro(build.model, 'x'.repeat(100000), buildOutput, 1) +
      geminiEstimateMicro(repair.model, 'x'.repeat(100000), repairOutput, 1) +
      inspection
    expect(total).toBeLessThan(referenceDesignBudget.defaultAllowanceMicro)
    expect(
      replicaProviderCall(call, false, build.provider).request.images
    ).toHaveLength(1)
  })
  it('uses the admin choice over the deployment setting', () => {
    const settings = { ...connected, GEMINI_REPLICA_MODEL: 'gemini-3.8-flash' }
    expect(
      aiSetup(
        'plan',
        replicaProviderEnv('plan', false, settings, {
          model: 'gemini-4-carbon'
        })
      )
    ).toMatchObject({ model: 'gemini-4-carbon' })
  })
  it('sends the complete saved text and unchanged token cap through the text adapter', () => {
    const selected = replicaProviderCall(call, true, 'openai')
    expect(selected.request.images).toBeUndefined()
    expect(selected.request.user).toBe(call.request.user)
    expect(selected.request.maxOutputTokens).toBe(10000)
    expect(selected.tenantId).toBe(call.tenantId)
    expect(call.request.images).toHaveLength(1)
  })
  it('never drops the screenshot from a new visual build or Gemini correction', () => {
    expect(replicaProviderCall(call, false, 'openai')).toBe(call)
    expect(replicaProviderCall(call, true, 'gemini')).toBe(call)
  })
})
