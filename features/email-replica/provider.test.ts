// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { replicaProviderEnv, replicaProviderCall } from './provider'
import { aiSetup } from '@/features/ai/setup'
import type { AiCall } from '@/features/agents/runtime'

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
  it('keeps the configured visual provider for initial composition', () => {
    expect(replicaProviderEnv('plan', false, connected)).toBe(connected)
    expect(aiSetup('plan', connected).provider).toBe('gemini')
  })
  it('uses an already connected priced text model only for a saved correction', () => {
    const selected = replicaProviderEnv('copy', true, connected)
    expect(aiSetup('copy', selected)).toMatchObject({
      ready: true,
      provider: 'openai',
      model: 'gpt-6.1-terra'
    })
    expect(connected.AI_V2_PROVIDER).toBeUndefined()
  })
  it.each([
    env({ GEMINI_API_KEY: 'synthetic' }),
    { ...connected, OPENAI_COPY_MODEL: 'unpriced-model' },
    { ...connected, AI_DEFAULT_PROVIDER: 'fake' }
  ])(
    'does not activate an unusable alternative or bypass the fake guard',
    (settings) => {
      expect(replicaProviderEnv('copy', true, settings)).toBe(settings)
    }
  )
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
